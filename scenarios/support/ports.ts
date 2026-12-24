import { connect, createServer, type Server } from 'node:net';
import { networkInterfaces } from 'node:os';

import { lines, run } from './commands.js';

const FIRST_PORT = 20_000;
const LAST_PORT = 39_999;
const CONNECT_TIMEOUT_MS = 1_000;
const LOOPBACK = '127.0.0.1';
/** Checked one by one: on macOS a wildcard bind succeeds while a specific address is taken, and the other way round. */
const LOCAL_ADDRESSES = [LOOPBACK, '::1', '0.0.0.0', '::'];

const reservedPorts = new Set<number>();

function listen(port: number, host: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = createServer((socket) => socket.destroy());
    server.once('error', reject);
    server.listen({ port, host, exclusive: true }, () => resolve(server));
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function errorCode(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error ? String(error.code) : undefined;
}

export async function isPortFree(port: number): Promise<boolean> {
  for (const host of LOCAL_ADDRESSES) {
    try {
      await close(await listen(port, host));
    } catch (error) {
      if (errorCode(error) === 'EADDRINUSE') return false;
      // A machine without IPv6 cannot have the port taken on an IPv6 address.
      if (errorCode(error) !== 'EADDRNOTAVAIL' && errorCode(error) !== 'EAFNOSUPPORT') throw error;
    }
  }
  return true;
}

export async function takenPorts(ports: readonly number[]): Promise<number[]> {
  const taken: number[] = [];
  for (const port of ports) {
    if (!(await isPortFree(port))) taken.push(port);
  }
  return taken;
}

/** Picks a random free port in 20000-39999. Random, so that parallel workers and parallel runs do not collide. */
export async function findFreePort(): Promise<number> {
  for (;;) {
    const port = FIRST_PORT + Math.floor(Math.random() * (LAST_PORT - FIRST_PORT + 1));
    if (reservedPorts.has(port)) continue;
    reservedPorts.add(port);
    if (await isPortFree(port)) return port;
  }
}

export interface OccupiedPort {
  release(): Promise<void>;
}

/** Makes sure the port is taken: by this process, or by whoever already holds it (their process is left alone). */
export async function occupyPort(port: number): Promise<OccupiedPort> {
  try {
    const server = await listen(port, LOOPBACK);
    return { release: () => close(server) };
  } catch (error) {
    if (errorCode(error) !== 'EADDRINUSE') throw error;
    return { release: async () => {} };
  }
}

export function acceptsConnections(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host, timeout: CONNECT_TIMEOUT_MS });
    const finish = (accepted: boolean) => {
      socket.destroy();
      resolve(accepted);
    };
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

/**
 * IPv4 addresses under which other machines see this one. Tunnels of VPN clients accept a connection to any port, even
 * to one nobody listens on, so they tell nothing and are left out.
 */
export async function findExternalAddresses(): Promise<string[]> {
  const candidates = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter((address) => address.family === 'IPv4' && !address.internal)
    .map((address) => address.address);
  const unusedPort = await findFreePort();
  const honest: string[] = [];
  for (const address of candidates) {
    if (!(await acceptsConnections(unusedPort, address))) honest.push(address);
  }
  return honest;
}

/** Process ids listening on the port. */
export async function listenersOf(port: number): Promise<number[]> {
  const { output } = await run('lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN']);
  return lines(output).map(Number);
}
