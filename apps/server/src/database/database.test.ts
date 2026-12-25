import { once } from 'node:events';
import { type AddressInfo, createServer, type Server, type Socket } from 'node:net';

import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { type Database, openDatabase } from './database.ts';

const INTEGER_BYTES = 4;
/** The letter of the message and its length. */
const HEADER_BYTES = 1 + INTEGER_BYTES;

function message(letter: string, content: Buffer): Buffer {
  const length = Buffer.alloc(INTEGER_BYTES);
  length.writeInt32BE(INTEGER_BYTES + content.length);
  return Buffer.concat([Buffer.from(letter), length, content]);
}

const LOGGED_IN = message('R', Buffer.alloc(INTEGER_BYTES));
const READY = message('Z', Buffer.from('I'));
const DONE = message('C', Buffer.from('DONE\0'));
/** What PostgreSQL says when it is stopped or when somebody ends the connection. */
const TERMINATED = message('E', Buffer.from('SFATAL\0C57P01\0Mterminating connection due to administrator command\0\0'));

/** As much of PostgreSQL as a transaction without results needs. It lets anybody in, and every statement succeeds. */
function answer(socket: Socket): void {
  let isLoggedIn = false;
  let received = Buffer.alloc(0);
  socket.on('error', () => socket.destroy());
  socket.on('data', (chunk: Buffer) => {
    received = Buffer.concat([received, chunk]);
    if (!isLoggedIn) {
      isLoggedIn = true;
      received = Buffer.alloc(0);
      socket.write(Buffer.concat([LOGGED_IN, READY]));
      return;
    }
    while (received.length >= HEADER_BYTES) {
      const size = 1 + received.readInt32BE(1);
      if (received.length < size) return;
      if (received.toString('latin1', 0, 1) === 'Q') socket.write(Buffer.concat([DONE, READY]));
      received = received.subarray(size);
    }
  });
}

const onConnectionLost = vi.fn<(error: Error) => void>();
let connections: Socket[];
let postgres: Server;
let database: Database;

beforeEach(async () => {
  onConnectionLost.mockReset();
  connections = [];
  postgres = createServer((socket) => {
    connections.push(socket);
    answer(socket);
  }).listen(0, '127.0.0.1');
  await once(postgres, 'listening');
  const { port } = postgres.address() as AddressInfo;
  database = openDatabase({ url: `postgres://somebody:something@127.0.0.1:${port}/rms`, onConnectionLost });
});

afterEach(async () => {
  await database.close();
  for (const socket of connections) socket.destroy();
  postgres.close();
});

const NOTHING = sql.raw('select');

test.each(['inShortTransaction', 'inTransaction'] as const)(
  'a connection that breaks between two statements fails only its own work: %s',
  async (kind) => {
    const work = database[kind](async (transaction) => {
      await transaction.execute(NOTHING);
      connections[0]?.end(TERMINATED);
      // Without anybody who listens this error ends the whole process.
      await vi.waitFor(() => expect(onConnectionLost).toHaveBeenCalled());
      await transaction.execute(NOTHING);
    });

    await expect(work).rejects.toThrow('Failed query');
    expect(onConnectionLost.mock.calls[0]?.[0].message).toMatch(/terminating connection/);
    await expect(database[kind](async () => 'recorded')).resolves.toBe('recorded');
    expect(connections, 'the broken connection is not used again').toHaveLength(2);
  },
);

test('a connection that stays whole is used again, and nobody goes on listening to it', async () => {
  const onWarning = vi.fn<(warning: Error) => void>();
  process.on('warning', onWarning);
  for (let index = 0; index < 20; index += 1) await database.inShortTransaction((transaction) => transaction.execute(NOTHING));
  process.off('warning', onWarning);

  expect(connections).toHaveLength(1);
  expect(onWarning, 'Node warns about more than ten listeners').not.toHaveBeenCalled();
});
