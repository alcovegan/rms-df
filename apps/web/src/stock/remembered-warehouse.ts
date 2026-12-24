import { z } from 'zod';

import { openStorage, readStored, writeStored } from '../lib/storage.ts';

const KEY = 'rms:warehouse';
const storage = openStorage('localStorage');

/** The warehouse that was looked at last, also after the browser was closed. It may be gone since. */
export function readRememberedWarehouse(): string | undefined {
  return readStored(storage, KEY, z.string());
}

export function rememberWarehouse(id: string): void {
  writeStored(storage, KEY, id);
}
