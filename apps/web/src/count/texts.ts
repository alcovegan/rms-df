import { commonRefusals, type FateTexts, type NoticeText, type RefusalTexts, sendingTexts } from '../forms/texts.ts';

export const countTexts = {
  ...sendingTexts,
  heading: 'Инвентаризация',
  /** What to do before, when to count, and why no figure of the books is shown. */
  explanation:
    'Сначала запишите все приёмки и приготовления. Забытую приёмку можно записать и потом: укажите время привоза. Считайте, пока кухня не работает: проданное исказит итог. Остаток по учёту RMS не показывает, чтобы не влиять на подсчёт.',
  warehouse: 'Склад',
  chooseWarehouse: 'Выберите склад',
  loading: 'Загружаем список товаров…',
  emptyField: 'Пустое поле значит, что товар не считали: его остаток не изменится. Если товара нет, введите 0.',
  progress: 'Посчитано',
  of: 'из',
  send: 'Записать',
  sendPart: 'Записать первые 200',
  nothingCounted: 'Введите количество хотя бы одного товара',
  tooMany: 'За один раз можно записать не больше 200 товаров. Запишите первые 200, остальное останется в форме для следующего раза.',
  notInList: 'Нет товара в списке? Сначала введите его начальный остаток, потом его можно будет считать.',
  enterOpening: 'Ввести начальный остаток',
} as const;

export const countMistakes = { warehouse: 'Выберите склад' } as const;

export const emptySheetText: NoticeText = {
  heading: 'Считать пока нечего',
  explanation: 'На этот склад ещё ничего не записали. Введите начальный остаток: сколько товара лежит и по какой цене он куплен.',
};

export const goneWarehouseText: NoticeText = {
  heading: 'Этого склада больше нет',
  explanation: 'Выберите другой склад. Введённое для этого склада не записано.',
};

export const countFate: FateTexts = {
  notSent: 'Ничего не отправлено. Всё введённое осталось, его можно менять. Когда связь вернётся, нажмите «Записать» ещё раз.',
  unknown:
    'Неизвестно, записана ли инвентаризация. Нажмите «Повторить отправку»: повторять безопасно, дважды она не посчитается. До ответа изменить её нельзя.',
  unknownWithoutForm: 'Отправленная инвентаризация сохранена в этой вкладке. Когда связь вернётся, её можно будет безопасно повторить.',
};

export const countRefusals = {
  ...commonRefusals,
  no_opening_balance: {
    heading: 'У какого-то товара нет начального остатка',
    explanation: 'Ничего не записано, введённое осталось. Сначала введите начальный остаток этого товара, потом запишите инвентаризацию ещё раз.',
  },
  not_found: {
    heading: 'Склада или товара больше нет',
    explanation: 'Ничего не записано. Выберите склад заново и проверьте список.',
  },
} as const satisfies RefusalTexts;

export const resultTexts = {
  heading: 'Инвентаризация',
  loading: 'Загружаем итог…',
  olderData: 'Ниже — то, что загружено раньше.',
  recorded: 'Записано',
  shortages: 'Недостача',
  surpluses: 'Излишек',
  /** Instead of a sum. */
  none: 'нет',
  counted: 'Посчитали',
  books: 'По учёту',
  agrees: 'Сходится',
  /** «Недостача 0,8 кг на 282,48 ₽», «… на сумму меньше копейки» */
  worth: 'на',
  sum: 'сумму',
  lessThanKopeck: 'меньше\u00A0копейки',
  goodsBelowZero: 'По записям ушло больше, чем было. Скорее всего, не записана приёмка.',
  recordReceipt: 'Запишите её и укажите, когда привезли товар: остаток не изменится, а этот итог исправится сам.',
  countAfterReceipt: 'Если вы её уже записали после подсчёта, посчитайте товар ещё раз.',
  preparationBelowZero: 'По записям ушло больше, чем было. Скорее всего, не записано приготовление.',
  /** A cooking is always one of now. It comes after the count, so it adds what has been counted already. */
  countAfterCooking: 'Если запишете его теперь, посчитайте заготовку ещё раз: иначе оно прибавится к уже посчитанному.',
  /** Something from before the count has come or was corrected. */
  changed:
    'Что-то, что случилось до этого подсчёта, записали или исправили позже, и цифры стали другими. У таких товаров ниже сказано, что получилось сначала.',
  atFirst: 'Сначала:',
  /** The same words for every count: a doubt about a certain number would be a guess. */
  mistyped:
    'Ввели не то число? Посчитайте этот товар ещё раз, и остаток станет верным. В новом итоге будет разница с ошибочным числом, но она не настоящая. Обе записи останутся в журнале.',
  countAgain: 'Посчитать ещё раз',
  countRest: 'Записать остальное',
  openStock: 'Открыть склад',
  openJournal: 'Открыть журнал',
} as const;

export const unknownCount: NoticeText = {
  heading: 'Инвентаризация не найдена',
  explanation: 'Возможно, адрес скопирован не целиком. Откройте журнал и нажмите «Открыть итог» у нужной инвентаризации.',
};

const plurals = new Intl.PluralRules('ru-RU');

/** More was typed than goes at once. */
export function describeRest(count: number): string {
  const form = plurals.select(count);
  if (form === 'one') return `Записано не всё: остался ${count} товар, он ждёт в форме.`;
  return `Записано не всё: остальные ${count} ${form === 'few' ? 'товара' : 'товаров'} ждут в форме.`;
}
