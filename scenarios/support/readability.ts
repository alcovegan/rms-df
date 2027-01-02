import type { Page } from '@playwright/test';

/** Requirements of scenario S51 of the product description. */
export const PHONE_WIDTH = 360;
export const MIN_CONTRAST = 4.5;
export const MIN_BUTTON_SIZE = 44;

const BUTTONS = 'button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"], summary';

export interface TextContrast {
  readonly text: string;
  readonly ratio: number;
}

/**
 * Contrast of every visible text by the WCAG formula. Colours are read back from a canvas, so any CSS notation
 * (`oklch`, `color-mix` and so on) works. Half-transparent layers and `opacity` are taken into account.
 */
export function measureTextContrast(page: Page): Promise<TextContrast[]> {
  return page.evaluate(() => {
    type Rgb = [number, number, number];
    interface Layer {
      readonly background: { rgb: Rgb; alpha: number };
      readonly opacity: number;
    }
    const context = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('This browser has no 2D canvas');

    const parseColor = (css: string): { rgb: Rgb; alpha: number } => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = css;
      context.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(0, 0, 1, 1).data;
      return { rgb: [red, green, blue], alpha: alpha / 255 };
    };
    const mix = (below: Rgb, above: Rgb, alpha: number): Rgb => [
      below[0] + (above[0] - below[0]) * alpha,
      below[1] + (above[1] - below[1]) * alpha,
      below[2] + (above[2] - below[2]) * alpha,
    ];
    const luminance = (rgb: Rgb): number => {
      const [red = 0, green = 0, blue = 0] = rgb.map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const paint = (layers: readonly Layer[], backdrop: Rgb, text: { rgb: Rgb; alpha: number } | undefined): Rgb => {
      const [layer, ...inner] = layers;
      if (!layer) return text ? mix(backdrop, text.rgb, text.alpha) : backdrop;
      const filled = mix(backdrop, layer.background.rgb, layer.background.alpha);
      return mix(backdrop, paint(inner, filled, text), layer.opacity);
    };
    const layersOf = (element: Element): Layer[] => {
      const layers: Layer[] = [];
      for (let current: Element | null = element; current; current = current.parentElement) {
        const style = getComputedStyle(current);
        if (style.backgroundImage !== 'none') {
          throw new Error(`Cannot measure contrast of "${element.textContent}": there is an image or a gradient below`);
        }
        layers.unshift({ background: parseColor(style.backgroundColor), opacity: Number(style.opacity) });
      }
      return layers;
    };

    // The canvas colour of the browser: white, or almost black if the page declares a dark colour scheme.
    const probe = document.createElement('div');
    probe.style.color = 'Canvas';
    probe.style.colorScheme = getComputedStyle(document.documentElement).colorScheme;
    document.documentElement.append(probe);
    const canvas = parseColor(getComputedStyle(probe).color).rgb;
    probe.remove();

    const results: { text: string; ratio: number }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? '';
      const element = node.parentElement;
      if (text === '' || !element || !element.checkVisibility({ visibilityProperty: true })) continue;
      const { width, height } = element.getBoundingClientRect();
      if (width <= 1 || height <= 1) continue; // text for screen readers only
      const layers = layersOf(element);
      const style = getComputedStyle(element);
      // The text of a chart is painted with its fill.
      const color = parseColor(element instanceof SVGElement ? style.fill : style.color);
      const [first = 0, second = 0] = [
        luminance(paint(layers, canvas, color)),
        luminance(paint(layers, canvas, undefined)),
      ].sort((one, other) => other - one);
      results.push({ text, ratio: (first + 0.05) / (second + 0.05) });
    }
    return results;
  });
}

/** Brightness of the page background from 0 (black) to 255 (white), taken from what is really painted. */
export async function measureBackgroundBrightness(page: Page): Promise<number> {
  const screenshot = await page.screenshot({ animations: 'disabled' });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    if (!context) throw new Error('This browser has no 2D canvas');
    context.drawImage(image, 0, 0, 1, 1, 0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
    return (red + green + blue) / 3;
  }, screenshot.toString('base64'));
}

export interface WidthReport {
  readonly viewportWidth: number;
  readonly contentWidth: number;
  /** Visible texts that stick out of the screen, even if the page hides the scroll bar. */
  readonly cutTexts: string[];
}

export function measureWidth(page: Page): Promise<WidthReport> {
  return page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const cutTexts: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? '';
      if (text === '' || !node.parentElement?.checkVisibility({ visibilityProperty: true })) continue;
      const own = node.parentElement.getBoundingClientRect();
      if (own.width <= 1 || own.height <= 1) continue; // text for screen readers only
      range.selectNodeContents(node);
      const { left, right } = range.getBoundingClientRect();
      if (left < -0.5 || right > viewportWidth + 0.5) cutTexts.push(text);
    }
    const contentWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    return { viewportWidth, contentWidth, cutTexts };
  });
}

/** Visible buttons smaller than 44 by 44 points. */
export function findSmallButtons(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ selector, minSize }) =>
      [...document.querySelectorAll(selector)]
        .filter((button) => button.checkVisibility({ visibilityProperty: true }))
        .map((button) => ({ button, box: button.getBoundingClientRect() }))
        .filter(({ box }) => box.width < minSize || box.height < minSize)
        .map(({ button, box }) => `${button.textContent?.trim()} ${box.width}x${box.height}`),
    { selector: BUTTONS, minSize: MIN_BUTTON_SIZE },
  );
}

export interface Edges {
  readonly left: number;
  readonly right: number;
}

/**
 * The left and right edges of what a person sees in the header and in the content of the page. In the header these are
 * its texts and links with their own padding, in the content everything that is painted: cards, fields, buttons, bars. A
 * wide `main` with a narrow card in the middle is therefore narrow. A background as wide as the window has no edges.
 */
export function measureEdges(page: Page): Promise<{ readonly header: Edges; readonly content: Edges }> {
  return page.evaluate(() => {
    const isVisible = (element: Element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const hasOwnText = (element: Element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
    const isPainted = (element: Element) => {
      const style = getComputedStyle(element);
      const isFilled = !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor);
      const hasBorder = ['Top', 'Left', 'Bottom', 'Right'].some((side) => Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0);
      return isFilled || hasBorder || style.boxShadow !== 'none';
    };
    const edgesOf = (name: string, elements: readonly Element[]) => {
      const boxes = elements
        .filter(isVisible)
        .map((element) => element.getBoundingClientRect())
        .filter(({ width, height }) => width > 1 && height > 1 && width < document.documentElement.clientWidth);
      if (boxes.length === 0) throw new Error(`There is nothing to be seen in the ${name}`);
      return { left: Math.min(...boxes.map(({ left }) => left)), right: Math.max(...boxes.map(({ right }) => right)) };
    };
    const header = [...document.querySelectorAll('header *')].filter((element) => element.matches('a, button') || hasOwnText(element));
    return { header: edgesOf('header', header), content: edgesOf('content', [...document.querySelectorAll('main *')].filter(isPainted)) };
  });
}

/**
 * The edges of every row of cards in the content. One wide button could hide from `measureEdges` that all the cards above
 * it are narrow. Cards that stand side by side are one row. Links, buttons and small marks are no cards.
 */
export function measureCardRows(page: Page): Promise<Edges[]> {
  return page.evaluate(() => {
    const leastHeight = 48;
    const isPainted = (element: Element) => {
      const { backgroundColor, boxShadow, borderTopWidth } = getComputedStyle(element);
      return !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(backgroundColor) || boxShadow !== 'none' || Number.parseFloat(borderTopWidth) > 0;
    };
    const cards: Element[] = [];
    const visit = (element: Element): void => {
      // It has no box of its own, so nobody could see it, but what is in it can be seen.
      if (getComputedStyle(element).display === 'contents') {
        for (const child of element.children) visit(child);
        return;
      }
      if (element.matches('a, button, input, select') || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return;
      const isCard = isPainted(element) && element.getBoundingClientRect().height >= leastHeight;
      if (isCard) cards.push(element);
      else for (const child of element.children) visit(child);
    };
    for (const child of document.querySelector('main')?.children ?? []) visit(child);
    const boxes = cards.map((card) => card.getBoundingClientRect()).toSorted((one, other) => one.top - other.top);
    const rows: { left: number; right: number; bottom: number }[] = [];
    for (const { left, right, top, bottom } of boxes) {
      const last = rows.at(-1);
      if (last && top < last.bottom - 1) {
        last.left = Math.min(last.left, left);
        last.right = Math.max(last.right, right);
        last.bottom = Math.max(last.bottom, bottom);
      } else rows.push({ left, right, bottom });
    }
    return rows.map(({ left, right }) => ({ left, right }));
  });
}

/**
 * Texts that go on in another line although there is room on their right: in their own box, or in a card around it. Only
 * a tenth of the width may stay free. What stands beside a text takes its room.
 */
export function findNeedlessWraps(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const mostFree = 0.1;
    const main = document.querySelector('main');
    if (!main) throw new Error('The page has no content');
    const isVisible = (element: Element) => element.checkVisibility({ visibilityProperty: true }) && element.getBoundingClientRect().width > 1;
    /** A box that is not there itself, `display: contents`, is replaced by what is in it. */
    const childrenOf = (element: Element): Element[] =>
      [...element.children].flatMap((child) => (getComputedStyle(child).display === 'contents' ? childrenOf(child) : isVisible(child) ? [child] : []));
    const found = new Set<string>();
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim() || !node.parentElement || !isVisible(node.parentElement)) continue;
      // The texts of a chart stand where its days are, none of them goes on in another line.
      if (node.parentElement.closest('svg')) continue;
      let box: Element = node.parentElement;
      while (box !== main && box.parentElement && getComputedStyle(box).display.startsWith('inline')) box = box.parentElement;
      if (box.matches('a, button, select, option, label')) continue;
      range.selectNodeContents(box);
      const lines = [...range.getClientRects()].filter(({ width }) => width > 1).toSorted((one, other) => one.top - other.top);
      const [first] = lines;
      if (!first || !lines.some(({ top }) => top >= first.bottom - 1)) continue;
      // Only what stands beside it takes its room, not what stands above or below.
      let { top, bottom } = box.getBoundingClientRect();
      for (let outer = box.parentElement; box !== main && outer; outer = outer === main ? null : outer.parentElement) {
        const style = getComputedStyle(outer);
        if (style.display === 'contents') continue;
        const edges = outer.getBoundingClientRect();
        const right = edges.right - Number.parseFloat(style.paddingRight) - Number.parseFloat(style.borderRightWidth);
        const beside = childrenOf(outer).map((child) => child.getBoundingClientRect()).filter((child) => child.top < bottom - 1 && child.bottom > top + 1);
        const free = right - Math.max(...beside.map((child) => child.right));
        if (free > edges.width * mostFree) found.add(`${Math.round(free)} free: ${box.textContent?.trim()}`);
        ({ top, bottom } = edges);
      }
    }
    return [...found];
  });
}
