import { beforeEach, expect, test, vi } from 'vitest';

import { createPressWatch } from './after-press.ts';

/** What the browser does when a finger or a mouse presses a button right after a field: the order of the events. */
let page: EventTarget;
let events: string[];
const fire = (name: string) => {
  events.push(name);
  page.dispatchEvent(new Event(name));
};
const quiet = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  page = new EventTarget();
  events = [];
});

test('a mouse: the page waits until the button is released, however long that takes, and until its click', async () => {
  const afterPress = createPressWatch(page);

  fire('pointerdown');
  afterPress(() => events.push('message'));
  await quiet();
  fire('pointerup');
  fire('click');
  await quiet();

  expect(events).toEqual(['pointerdown', 'pointerup', 'click', 'message']);
});

test('a finger: the field is left when the finger is gone already, and the click follows at once', async () => {
  const afterPress = createPressWatch(page);

  fire('pointerdown');
  fire('pointerup');
  afterPress(() => events.push('message'));
  fire('click');
  await quiet();

  expect(events).toEqual(['pointerdown', 'pointerup', 'click', 'message']);
});

test.each(['pointercancel', 'nothing at all'])('with %s the message still comes, once', async (end) => {
  const afterPress = createPressWatch(page);
  const tell = vi.fn<() => void>();

  if (end === 'pointercancel') fire('pointerdown');
  afterPress(tell);
  if (end === 'pointercancel') fire(end);
  await quiet();
  fire('pointerdown');
  fire('pointerup');
  await quiet();

  expect(tell).toHaveBeenCalledTimes(1);
});
