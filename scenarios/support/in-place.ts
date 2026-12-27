import { expect, type Page, test } from '@playwright/test';

import { findNeedlessWraps, measureCardRows, measureEdges, measureWidth } from './readability.js';

/** Boxes may end on a part of a point. */
const TOLERANCE = 1.5;

/** Everything is as wide as the header, nothing sticks out, and no text goes on in another line beside an empty place. */
export async function expectInPlace(page: Page, what: string): Promise<void> {
  const { header, content } = await measureEdges(page);
  expect.soft(Math.abs(content.left - header.left), `${what}: left edges, ${content.left} and ${header.left}`).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(content.right - header.right), `${what}: right edges, ${content.right} and ${header.right}`).toBeLessThanOrEqual(TOLERANCE);
  const rows = await measureCardRows(page);
  expect.soft(rows.length, `${what}: there are cards`).toBeGreaterThan(0);
  const narrow = rows.filter(({ left, right }) => Math.abs(left - header.left) > TOLERANCE || Math.abs(right - header.right) > TOLERANCE);
  expect.soft(narrow, `${what}: every card or row of cards is as wide as the header, ${header.left} to ${header.right}`).toEqual([]);
  const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
  expect.soft(contentWidth, `${what}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
  expect.soft(cutTexts, `${what}: no text outside of the window`).toEqual([]);
  expect.soft(await findNeedlessWraps(page), `${what}: no text wraps beside an empty place`).toEqual([]);
  await test.info().attach(what, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}
