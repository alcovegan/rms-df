export const appTexts = {
  product: 'RMS',
  navigation: 'Разделы',
  morning: 'Утро',
  venueDay: 'День заведения',
  plan: 'План фудкоста',
  shortages: 'Недостачи',
  priceRises: 'Подорожавшие товары',
  structure: 'Структура группы',
  stock: 'Склад',
  receipt: 'Приёмка',
  opening: 'Начальный остаток',
  cooking: 'Приготовление',
  count: 'Инвентаризация',
  countResult: 'Итог инвентаризации',
  correction: 'Исправление цены',
  purchases: 'Закупки',
  newOrder: 'Новый заказ',
  agreedPrice: 'Договорная цена',
  recipes: 'Рецептуры',
  newRecipe: 'Новая рецептура',
  journal: 'Журнал',
  shifts: 'Смены',
  shift: 'Смена',
  system: 'Состояние системы',
  signIn: 'Вход',
  invite: 'Новый пароль',
  me: 'Вы',
  employees: 'Сотрудники',
  loading: 'Загружаем…',
} as const;

export const closedTexts = {
  closed: { heading: 'Раздел вам не открыт', explanation: 'Если он нужен для работы, попросите владельца.' },
  /** The role is enough, but it works only in some of the venues. */
  common: { heading: 'Это общее для всей группы', explanation: 'Менять может тот, чья роль действует на всю группу.' },
  /** The name of a page follows. */
  open: 'Открыть',
} as const;
