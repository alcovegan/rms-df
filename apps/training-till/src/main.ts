import { createDefaultShifts } from './default-shifts.ts';
import { spreadOverShift } from './shifts.ts';
import { createTill } from './till.ts';

/** The system is reachable only from this machine. */
const HOST = '127.0.0.1';
const MAX_PORT = 65_535;

const port = Number(process.env['TRAINING_TILL_PORT']);
if (!Number.isInteger(port) || port < 1 || port > MAX_PORT) {
  throw new Error('TRAINING_TILL_PORT is missing or wrong. Start the system with "pnpm dev"');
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

till.listen(port, HOST, () => console.log(`The training till listens on http://${HOST}:${port}`));
