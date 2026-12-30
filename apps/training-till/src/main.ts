import { isIP } from 'node:net';

import { createDefaultShifts } from './default-shifts.ts';
import { spreadOverShift } from './shifts.ts';
import { createTill } from './till.ts';

/** Only this machine can reach the till, unless somebody says otherwise. */
const DEFAULT_HOST = '127.0.0.1';
const HOST_NAME = /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/i;
const MAX_PORT = 65_535;

const port = Number(process.env['TRAINING_TILL_PORT']);
if (!Number.isInteger(port) || port < 1 || port > MAX_PORT) {
  throw new Error('TRAINING_TILL_PORT is missing or wrong. Start the system with "pnpm dev"');
}

const host = process.env['TRAINING_TILL_HOST'] || DEFAULT_HOST;
if (isIP(host) === 0 && !HOST_NAME.test(host)) {
  throw new Error('TRAINING_TILL_HOST is wrong: it has to be a name or an address of a machine');
}

function readText(name: string): string {
  const text = process.env[name];
  if (!text) throw new Error(`${name} is missing. Start the system with "pnpm dev"`);
  return text;
}

/** Scenarios begin with an empty till and put there what they need. */
const NO_SHIFTS = 'none';

const till = createTill({
  login: readText('TRAINING_TILL_LOGIN'),
  password: readText('TRAINING_TILL_PASSWORD'),
  shifts: process.env['TRAINING_TILL_SHIFTS'] === NO_SHIFTS ? [] : createDefaultShifts(new Date()).map(spreadOverShift),
});

function stop(): void {
  till.close(() => process.exit(0));
  till.closeAllConnections();
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
// "pnpm dev" keeps this channel open: when it is killed, the till must not stay behind on its port. If that happened
// while the modules were loading, only the state tells about it.
process.once('disconnect', stop);
if (process.connected === false) process.exit(1);

till.listen(port, host, () => console.log(`The training till listens on ${host}, port ${port}`));
