import { expect, test } from 'vitest';

import { readAddress } from './settings.ts';

test('where people open RMS, without a path', () => {
  expect(readAddress({ RMS_ADDRESS: 'https://rms.example.org/' })).toBe('https://rms.example.org');
  expect(readAddress({ RMS_ADDRESS: 'http://127.0.0.1:14811' })).toBe('http://127.0.0.1:14811');
});

test('a server that nobody has told it still starts', () => {
  expect(readAddress({})).toBeUndefined();
  expect(readAddress({ RMS_ADDRESS: '' })).toBeUndefined();
});

test.each(['rms.example.org', 'ftp://rms.example.org', 'https://rms.example.org/morning', 'https://somebody:secret@rms.example.org', 'https://rms.example.org/?a=1'])('%s is no address of RMS', (address) => {
  expect(() => readAddress({ RMS_ADDRESS: address })).toThrow(/^Missing or wrong environment variables: RMS_ADDRESS$/);
});
