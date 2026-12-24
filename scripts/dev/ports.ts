import { createServer } from 'node:net';

/**
 * Each address is tried separately: macOS lets a program listen on one address of a port while another program holds
 * the same port on a different address, and the browser may then reach the wrong one.
 */
const LOCAL_ADDRESSES = ['127.0.0.1', '::1', '0.0.0.0', '::'];
/** This machine has no such address, so nobody can hold the port there. */
const ADDRESS_IS_MISSING = new Set(['EADDRNOTAVAIL', 'EAFNOSUPPORT']);

function canListen(port: number, host: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') resolve(false);
      else if (error.code !== undefined && ADDRESS_IS_MISSING.has(error.code)) resolve(true);
      else reject(error);
    });
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

async function isFree(port: number): Promise<boolean> {
  for (const host of LOCAL_ADDRESSES) {
    if (!(await canListen(port, host))) return false;
  }
  return true;
}

export async function findTakenPorts(ports: readonly number[]): Promise<number[]> {
  const taken: number[] = [];
  for (const port of ports) {
    if (!(await isFree(port))) taken.push(port);
  }
  return taken;
}
