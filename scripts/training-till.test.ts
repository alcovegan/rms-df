import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { askTrainingTill } from './training-till.ts';

const request = vi.fn<typeof fetch>();
const sell = () => askTrainingTill('POST', '/training/sales', {});

beforeEach(() => {
  request.mockReset().mockImplementation(async () => Response.json({}));
  vi.stubGlobal('fetch', request);
  vi.stubEnv('TRAINING_TILL_PORT', '24813');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test.each(['https://till.example', 'http://127.0.0.1:24814', 'https://127.0.0.1:24813', 'http://rms:very-secret@till.example', 'till.example'])(
  'nothing is asked of the training till while RMS works with another one: %s',
  async (url) => {
    vi.stubEnv('TILL_URL', url);

    await expect(sell()).rejects.toThrow(/TILL_URL.*другую кассу/);
    await expect(sell()).rejects.not.toThrow(/very-secret/);
    expect(request).not.toHaveBeenCalled();
  },
);

test.each(['', 'http://127.0.0.1:24813', 'http://127.0.0.1:24813/', 'http://localhost:24813'])(
  'the training till is asked if RMS works with it: "%s"',
  async (url) => {
    vi.stubEnv('TILL_URL', url);

    await expect(sell()).resolves.toMatchObject({ status: 200 });
    expect(request.mock.calls[0]?.[0]).toBe('http://127.0.0.1:24813/training/sales');
  },
);
