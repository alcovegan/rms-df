import { Writable } from 'node:stream';

import { DrizzleQueryError } from 'drizzle-orm';
import Fastify from 'fastify';
import { expect, test } from 'vitest';

import { createLoggerOptions, reasonOf } from './logging.ts';

const LINES = 900;
const SALES = Array.from({ length: LINES }, (_, index) => [`Тайное блюдо ${index}`, '450.5']).flat();
const QUERY = `insert into "rms"."sale_lines" ("dish_name", "sum") values (${SALES.map((_, index) => `:${index}`).join(', ')})`;
/** As `pg` throws it. */
const REASON = Object.assign(new Error('new row for relation "sale_lines" violates check constraint "sum_is_small"'), {
  name: 'error',
  code: '23514',
  detail: 'Failing row contains (Тайное блюдо 7, 450.5).',
});
const FAILED = new DrizzleQueryError(QUERY, SALES, REASON);

/** Logs through the real server logger and returns what was written. */
function log(error: unknown): string {
  let output = '';
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      output += chunk.toString();
      done();
    },
  });
  Fastify({ logger: { ...createLoggerOptions(), stream } }).log.error({ err: error }, 'could not save');
  return output;
}

test('a query that failed is logged with the reason of the database and without the sales in it', () => {
  const output = log(FAILED);

  expect(output).not.toMatch(/Тайное|450\.5/);
  expect(output.length).toBeLessThan(5_000);
  expect(JSON.parse(output)).toMatchObject({
    err: {
      message: expect.stringContaining('violates check constraint "sum_is_small"') as string,
      code: '23514',
      query: expect.stringMatching(/^insert into "rms"\."sale_lines"/) as string,
      stack: expect.stringMatching(/^\s+at /) as string,
    },
  });
});

test('in one short line it is the reason and its code', () => {
  expect(reasonOf(FAILED)).toBe('new row for relation "sale_lines" violates check constraint "sum_is_small" (23514)');
});

test.each([
  ['an error', new Error('Query read timeout'), 'Query read timeout'],
  ['an error with a cause', new Error('no answer', { cause: new Error('socket closed') }), 'no answer: socket closed'],
  ['something that is not an error', 'just a text', 'just a text'],
  // This is how Node tells about a refused connection to a name with two addresses. Its own message is empty.
  ['several errors at once', new AggregateError([new Error('::1 refused'), new Error('127.0.0.1 refused')]), '::1 refused; 127.0.0.1 refused'],
])('the reason of %s', (_what, error, reason) => {
  expect(reasonOf(error)).toBe(reason);
});
