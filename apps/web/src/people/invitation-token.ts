import { z } from 'zod';

import { openStorage, readStored, writeStored } from '../lib/storage.ts';

const KEY = 'rms:invitation';
const storage = openStorage('sessionStorage');
let token = readStored(storage, KEY, z.string());

/**
 * Takes the token out of the address, so that nobody finds it there later. A phone may throw the page away while the person
 * looks for a password in another app, so the tab remembers it until the link is used.
 */
export function takeToken(): string | undefined {
  const inAddress = window.location.hash.slice(1);
  if (inAddress !== '') {
    token = inAddress;
    writeStored(storage, KEY, token);
    window.history.replaceState(null, '', window.location.pathname);
  }
  return token;
}

export function forgetToken(): void {
  token = undefined;
  writeStored(storage, KEY, undefined);
}
