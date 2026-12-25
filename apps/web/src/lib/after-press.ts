/** Does something that moves the page, but not before the click that is just being made has reached its button. */
export type AfterPress = (action: () => void) => void;

/**
 * A field is left in the middle of a click on something else. A message that appears right then pushes the button away
 * from under the finger, and the click gets lost.
 */
export function createPressWatch(page: Pick<EventTarget, 'addEventListener'>): AfterPress {
  let isPressed = false;
  let waiting: (() => void)[] = [];
  // The click comes right after the release, in the same turn of the browser.
  const runLater = (action: () => void): void => void setTimeout(action);
  const release = (): void => {
    isPressed = false;
    for (const action of waiting) runLater(action);
    waiting = [];
  };
  page.addEventListener('pointerdown', () => (isPressed = true), true);
  page.addEventListener('pointerup', release, true);
  page.addEventListener('pointercancel', release, true);
  return (action) => {
    if (isPressed) waiting.push(action);
    else runLater(action);
  };
}
