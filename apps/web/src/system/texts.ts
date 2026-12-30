import type { SystemStatus } from './check-system.ts';

export type PageState = SystemStatus['state'] | 'loading';

const START_COMMAND = 'pnpm dev';
export const GROUP_COMMAND = 'pnpm group:create M';
/** What a person has to type. Every one of them stands out in a text. */
export const COMMANDS: readonly string[] = [START_COMMAND, GROUP_COMMAND];

interface StateText {
  readonly heading: string;
  readonly explanation: string;
}

export const stateTexts: Record<PageState, StateText> = {
  loading: {
    heading: 'Проверяем систему…',
    explanation: 'Ждём первый ответ сервера, обычно это меньше секунды.',
  },
  working: {
    heading: 'Система работает',
    explanation: 'Сервер отвечает и получает данные из базы.',
  },
  'database-down': {
    heading: 'База данных недоступна',
    explanation:
      `Сервер на связи, но база ему не отвечает. Проверьте, что Docker запущен. Если это не помогло, перезапустите систему командой ${START_COMMAND}.`,
  },
  'server-down': {
    heading: 'Сервер не отвечает',
    explanation:
      `Проверьте терминал, в котором запущена система: там видна причина. Если команда ${START_COMMAND} уже завершилась, запустите её снова.`,
  },
};

export const pageTexts = {
  databaseTime: 'Время в базе данных',
  updatesItself: 'Страница обновляется сама',
  version: (shortNumber: string, moment: string) => `Версия ${shortNumber} от ${moment}`,
} as const;
