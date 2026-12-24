import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { createTill, type TillOptions } from '../till.ts';

export const LOGIN = 'cook';
export const PASSWORD = 'secret';

export function sha1(text: string): string {
  return createHash('sha1').update(text).digest('hex');
}

export interface Answer {
  readonly status: number;
  readonly type: string | null;
  readonly cookies: readonly string[];
  readonly text: string;
}

export interface Question {
  readonly token?: string;
  readonly form?: Readonly<Record<string, string>>;
  readonly json?: unknown;
}

/** Somebody who talks to the till over HTTP. */
export interface Visitor {
  readonly till: Server;
  ask(method: string, path: string, question?: Question): Promise<Answer>;
  /** Posts any text under any name. */
  send(path: string, message: { readonly token: string; readonly body: string; readonly type: string }): Promise<Answer>;
  logIn(form?: Readonly<Record<string, string>>): Promise<Answer>;
  /** Takes a place of its own and returns the token. */
  takePlace(): Promise<string>;
  putShifts(...shifts: readonly unknown[]): Promise<void>;
  configure(settings: Readonly<Record<string, number>>): Promise<void>;
  leave(): void;
}

export async function visitTill(options: TillOptions = {}): Promise<Visitor> {
  const till = createTill({ login: LOGIN, password: PASSWORD, shifts: [], ...options }).listen(0, '127.0.0.1');
  await once(till, 'listening');
  const address = `http://127.0.0.1:${(till.address() as AddressInfo).port}`;

  const read = async (response: Response): Promise<Answer> => ({
    status: response.status,
    type: response.headers.get('content-type'),
    cookies: response.headers.getSetCookie(),
    text: await response.text(),
  });
  const ask: Visitor['ask'] = async (method, path, { token, form, json } = {}) => {
    const body = form ? new URLSearchParams(form).toString() : JSON.stringify(json);
    const response = await fetch(`${address}${path}`, {
      method,
      headers: {
        ...(token === undefined ? {} : { cookie: `key=${token}` }),
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        ...(json === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body }),
    });
    return read(response);
  };
  const control = async (path: string, json: unknown): Promise<void> => {
    const { status, text } = await ask('PUT', path, { json });
    if (status !== 204) throw new Error(`The till answered ${status}: ${text}`);
  };
  const logIn: Visitor['logIn'] = (form = {}) =>
    ask('POST', '/resto/api/auth', { form: { login: LOGIN, pass: sha1(PASSWORD), ...form } });

  return {
    till,
    ask,
    send: async (path, { token, body, type }) =>
      read(await fetch(`${address}${path}`, { method: 'POST', headers: { cookie: `key=${token}`, 'content-type': type }, body })),
    logIn,
    async takePlace() {
      const { status, text } = await logIn({ licenseRequestId: randomUUID() });
      if (status !== 200) throw new Error(`No place: ${status} ${text}`);
      return text;
    },
    putShifts: (...shifts) => control('/training/shifts', { shifts }),
    configure: (settings) => control('/training/settings', settings),
    leave() {
      till.close();
      till.closeAllConnections();
    },
  };
}
