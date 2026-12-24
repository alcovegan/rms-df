import type { JournalEntry } from './ask-journal.ts';

export const journalTexts = {
  heading: 'Журнал',
  explanation: 'Последние 100 записей. Исправить или удалить запись нельзя.',
  loading: 'Загружаем журнал…',
  olderData: 'Ниже — то, что загружено раньше.',
  happened: 'Произошло',
  more: 'Показать остальное, строк:',
} as const;

export const actionNames: Readonly<Record<JournalEntry['action'], string>> = {
  goods_receipt_recorded: 'Приёмка',
  stocktake_recorded: 'Начальный остаток',
};

export const emptyJournalText = {
  heading: 'В журнале пока пусто',
  explanation: 'Записи появятся здесь сами после первой приёмки или начального остатка.',
} as const;
