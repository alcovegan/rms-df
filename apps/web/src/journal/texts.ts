import type { JournalEntry } from './ask-journal.ts';

export const journalTexts = {
  heading: 'Журнал',
  explanation: 'Последние 100 записей. Сами записи не меняются: новая цена — это новая запись.',
  loading: 'Загружаем журнал…',
  olderData: 'Ниже — то, что загружено раньше.',
  happened: 'Произошло',
  documentOf: 'Документ от',
  made: 'Получилось',
  output: 'Получается',
  validFrom: 'Действует с',
  taken: 'Списано',
  ingredients: 'Берём',
  previousPrice: 'была',
  correct: 'Исправить цену',
  more: 'Показать остальное, строк:',
} as const;

export const actionNames: Readonly<Record<JournalEntry['action'], string>> = {
  goods_receipt_recorded: 'Приёмка',
  stocktake_recorded: 'Начальный остаток',
  cooking_recorded: 'Приготовление',
  price_corrected: 'Исправление цены',
  recipe_recorded: 'Новая рецептура',
};

export const emptyJournalText = {
  heading: 'В журнале пока пусто',
  explanation: 'Записи появятся здесь сами после первой приёмки или начального остатка.',
} as const;
