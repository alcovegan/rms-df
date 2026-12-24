import { Writable } from 'node:stream';

import Fastify from 'fastify';
import { expect, test } from 'vitest';

import { createLoggerOptions } from './logging.ts';

/** Logs through the real server logger and returns what was written. */
function log(error: unknown): string {
  let output = '';
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      output += chunk.toString();
      done();
    },
  });
  Fastify({ logger: { ...createLoggerOptions(), stream } }).log.error({ err: error }, 'something broke');
  return output;
}

test('an error of the database is logged without the connection attached to it', () => {
  const client = { password: 'very-secret', secretKey: 131_647_238 };
  const error = Object.assign(new Error('terminating connection'), { code: '57P01', client });

  const output = log(error);

  expect(output).not.toMatch(/very-secret|secretKey|131647238/);
  expect(JSON.parse(output)).toMatchObject({
    msg: 'something broke',
    err: { type: 'Error', message: 'terminating connection', code: '57P01', stack: expect.stringContaining('Error') as string },
  });
});

test('something thrown that is not an error is logged as text', () => {
  expect(JSON.parse(log('just a text'))).toMatchObject({ err: { message: 'just a text' } });
});
