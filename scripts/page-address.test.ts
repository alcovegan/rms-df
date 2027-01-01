import { expect, test } from 'vitest';

import { readPageAddress } from './settings.ts';

test('without a setting it is the page of "pnpm dev", also on another port', () => {
  expect(readPageAddress({})).toBe('http://127.0.0.1:14811');
  expect(readPageAddress({ RMS_ADDRESS: '', WEB_PORT: '24811' })).toBe('http://127.0.0.1:24811');
});

test('a link begins right behind the address', () => {
  expect(readPageAddress({ RMS_ADDRESS: 'https://rms.example.org/' })).toBe('https://rms.example.org');
});

test('a wrong one is named in words, without its text: it may have a password in it', () => {
  const read = () => readPageAddress({ RMS_ADDRESS: 'https://somebody:secret@rms.example.org' });
  expect(read).toThrow(/^RMS_ADDRESS: нужен адрес/);
  expect(read).not.toThrow(/secret/);
});
