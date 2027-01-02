import type { JournalEntry } from './ask-journal.ts';

export const journalTexts = {
  heading: 'Журнал',
  explanation: 'Новые записи сверху. Сами записи не меняются: новая цена — это новая запись.',
  loading: 'Загружаем журнал…',
  olderData: 'Ниже — то, что загружено раньше.',
  happened: 'Произошло',
  documentOf: 'Документ от',
  made: 'Получилось',
  output: 'Получается',
  validFrom: 'Действует с',
  valid: 'Действует',
  supplier: 'Поставщик:',
  offAgreement: 'вне договорённостей',
  taken: 'Списано',
  ingredients: 'Берём',
  previousPrice: 'была',
  till: 'Касса',
  shift: 'Смена',
  shiftOf: 'Смена за',
  before: 'Было',
  after: 'Стало',
  openShift: 'Открыть смену',
  correct: 'Исправить цену',
  openCount: 'Открыть итог',
  counted: 'считали',
  target: 'План фудкоста:',
  previousTarget: 'было',
  showOlder: 'Показать более ранние',
  loadingOlder: 'Загружаем более ранние…',
  more: 'Показать остальное, строк:',
} as const;

/** Next to the button that has not brought anything. */
export const olderTroubles = {
  'server-down': 'Сервер не отвечает, более ранние записи не загрузились. Нажмите ещё раз.',
  'database-down': 'База данных недоступна, более ранние записи не загрузились. Нажмите ещё раз.',
} as const;

export const actionNames: Readonly<Record<JournalEntry['action'], string>> = {
  goods_receipt_recorded: 'Приёмка',
  stocktake_recorded: 'Начальный остаток',
  cooking_recorded: 'Приготовление',
  stock_count_recorded: 'Инвентаризация',
  price_corrected: 'Исправление цены',
  recipe_recorded: 'Новая рецептура',
  shift_corrected: 'Исправление смены',
  agreed_price_recorded: 'Договорная цена',
  purchase_order_recorded: 'Заказ поставщику',
  food_cost_target_recorded: 'Новый план',
  shortage_reviewed: 'Разобрали недостачу',
  price_rise_reviewed: 'Разобрали подорожание',
  structure_added: 'Структура группы',
  structure_changed: 'Структура группы',
  user_added: 'Новый сотрудник',
  user_changed: 'Исправление сотрудника',
  role_changed: 'Роль сотрудника',
  invitation_given: 'Ссылка для входа',
  password_set: 'Новый пароль',
};

export const emptyJournalText = {
  heading: 'В журнале пока пусто',
  explanation: 'Записи появятся здесь сами после первой приёмки или начального остатка.',
} as const;
