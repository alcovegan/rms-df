import { createServer, type Server } from 'node:http';

import { decimal } from '../../../packages/domain/src/index.ts';

/** For now it only says that it works. Shifts and sales in the format of iiko come later, see docs/adr/0006. */
export function createTill(): Server {
  return createServer((request, response) => {
    const isHealth = request.method === 'GET' && request.url === '/health';
    response.writeHead(isHealth ? 200 : 404, { 'content-type': 'application/json' });
    response.end(JSON.stringify(isHealth ? { status: 'ok' } : { error: 'not_found' }));
  });
}

export const PRICE = decimal('450');
