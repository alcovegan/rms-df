import { randomBytes, scrypt, type ScryptOptions, timingSafeEqual } from 'node:crypto';

const NAME = 'scrypt';
/** One attempt takes about a tenth of a second and 32 MiB. Every hash says its own numbers, so they can grow. */
const COST = 32_768;
const BLOCK_SIZE = 8;
const PARALLELIZATION = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 64;
/** scrypt takes 128 * N * r bytes. Node allows only 32 MiB unless it is told otherwise, and throws above that. */
const BYTES_OF_BLOCK = 128;
const ROOM = 2;

const STORED = new RegExp(`^${NAME}\\$(\\d+)\\$(\\d+)\\$(\\d+)\\$([\\w-]+)\\$([\\w-]+)$`);

interface Work {
  readonly cost: number;
  readonly blockSize: number;
  readonly parallelization: number;
}

const TODAY: Work = { cost: COST, blockSize: BLOCK_SIZE, parallelization: PARALLELIZATION };

interface PasswordHash extends Work {
  readonly salt: Buffer;
  readonly key: Buffer;
}

/** In place of a person who does not exist or has no password: whoever asks must not notice that from the time it takes. */
const OF_NOBODY: PasswordHash = { ...TODAY, salt: randomBytes(SALT_BYTES), key: randomBytes(KEY_BYTES) };

function derive(password: string, salt: Buffer, length: number, { cost, blockSize, parallelization }: Work): Promise<Buffer> {
  const options: ScryptOptions = { cost, blockSize, parallelization, maxmem: ROOM * BYTES_OF_BLOCK * cost * blockSize };
  return new Promise((resolve, reject) => {
    // One letter may be written in two ways, and two phones may not agree on it: "й" is one character or two.
    scrypt(password.normalize(), salt, length, options, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

function parse(stored: string): PasswordHash {
  const [, cost, blockSize, parallelization, salt = '', key = ''] = STORED.exec(stored) ?? [];
  // Without the text itself: errors get into the log.
  if (key === '') throw new Error('A stored password hash cannot be read');
  return {
    cost: Number(cost),
    blockSize: Number(blockSize),
    parallelization: Number(parallelization),
    salt: Buffer.from(salt, 'base64url'),
    key: Buffer.from(key, 'base64url'),
  };
}

/** What is kept of a password: `scrypt$32768$8$1$<salt>$<key>`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt, KEY_BYTES, TODAY);
  return [NAME, COST, BLOCK_SIZE, PARALLELIZATION, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/** Undefined: there is nobody with a password. Takes as long as a wrong password then. */
export async function isPasswordOf(stored: string | undefined, password: string): Promise<boolean> {
  const { salt, key, ...work } = stored === undefined ? OF_NOBODY : parse(stored);
  const isSame = timingSafeEqual(await derive(password, salt, key.length, work), key);
  return stored !== undefined && isSame;
}
