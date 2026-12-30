import { messageOf } from './messages.ts';

const ANSWER_TIMEOUT_MS = 5_000;
/** The place in `apps/web/index.html` where the interface appears. */
const PAGE_MARK = '<div id="root">';

export interface StagingAddresses {
  /** Asks for the common password, as everybody sees it. */
  readonly closed: string;
  /** The same without the password, only inside the container of the web part. */
  readonly open: string;
}

interface Answer {
  readonly status: number;
  readonly text: string;
}

async function ask(request: typeof fetch, url: string): Promise<Answer> {
  const response = await request(url, { redirect: 'manual', signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) });
  return { status: response.status, text: await response.text() };
}

function readVersion(text: string): unknown {
  const body: unknown = JSON.parse(text);
  return typeof body === 'object' && body !== null && 'version' in body ? body.version : undefined;
}

/**
 * What keeps this version from being a healthy one, in Russian and in one line, or undefined. That a program runs says
 * little: all questions go through the web part, as those of a person do.
 */
export async function findStagingProblem(
  request: typeof fetch,
  { closed, open }: StagingAddresses,
  version: string,
): Promise<string | undefined> {
  const problems: readonly [subject: string, find: () => Promise<string | undefined>][] = [
    [
      'страница',
      async () => {
        const { status, text } = await ask(request, `${open}/`);
        return status === 200 && text.includes(PAGE_MARK) ? undefined : `ответ ${status}, интерфейса в нём нет`;
      },
    ],
    [
      'общий пароль',
      async () => {
        const { status } = await ask(request, `${closed}/`);
        return status === 401 ? undefined : `без него ответ ${status} вместо 401`;
      },
    ],
    [
      'состояние системы',
      async () => {
        const { status } = await ask(request, `${open}/api/system/status`);
        return status === 200 ? undefined : `ответ ${status}`;
      },
    ],
    [
      'номер версии',
      async () => {
        const { status, text } = await ask(request, `${open}/api/system/version`);
        if (status !== 200) return `ответ ${status}`;
        return readVersion(text) === version ? undefined : 'сервер называет другую версию';
      },
    ],
  ];
  for (const [subject, find] of problems) {
    // Not an answer at all, or not the one of our server.
    const problem = await find().catch((error: unknown) => messageOf(error));
    if (problem) return `${subject}: ${problem}`.replaceAll(/\s+/g, ' ');
  }
  return undefined;
}
