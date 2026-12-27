import { commonRefusals, type FateTexts, type NoticeText, type RefusalTexts, sendingTexts, userMistake } from '../forms/texts.ts';
import { GROUP_COMMAND } from '../system/texts.ts';
import type { DocumentKind } from './entered-document.ts';

export const stockTexts = {
  heading: 'Склад',
  loading: 'Загружаем остатки…',
  warehouse: 'Склад',
  receive: 'Принять товар',
  cook: 'Приготовить',
  count: 'Посчитать товар',
  purchases: 'Закупки',
  open: 'Ввести начальный остаток',
  preparation: 'заготовка',
  belowZero: 'ниже нуля',
  olderData: 'Ниже — то, что загружено раньше.',
} as const;

/** Said once above the list. Which items it is about is marked in the list itself. */
export const belowZeroText: NoticeText = {
  heading: 'Продано больше, чем записано',
  explanation:
    'Касса продала блюда, на которые по записям не хватило продуктов. Скорее всего, приёмку или приготовление ещё не записали. Запишите их, а в приёмке укажите, когда привезли товар: остаток исправится сам.',
};

export const emptyStockText: NoticeText = {
  heading: 'Здесь пока ничего нет',
  explanation:
    'Посчитайте, что лежит на складе, и введите начальный остаток. Если склад ещё пустой, сразу примите первый товар.',
};

export const noGroupText: NoticeText = {
  heading: 'Сначала нужна группа',
  explanation: `В базе не хватает складов, людей или товаров. Выполните в терминале команду ${GROUP_COMMAND}: она создаст учебную группу или добавит в неё недостающее. Страница обновится сама.`,
};

export const formTexts = {
  ...sendingTexts,
  loading: 'Загружаем людей, склады и товары…',
  warehouse: 'Склад',
  item: 'Товар',
  line: 'Строка',
  quantity: 'Количество',
  price: 'Цена',
  chooseWarehouse: 'Выберите склад',
  chooseItem: 'Выберите товар',
  addLine: 'Добавить товар',
  removeLine: 'Удалить строку',
  mostLines: 'В одном документе не больше 200 строк. Остальное запишите следующим.',
  sum: 'Сумма',
  before: 'Было',
  after: 'Стало',
  inStock: 'На складе',
  average: 'Средняя',
  openStock: 'Открыть склад',
} as const;

/** When the goods of a receipt came. */
export const arrivalTexts = {
  question: 'Когда привезли',
  now: 'Сейчас',
  earlier: 'Раньше',
  moment: 'День и время',
  today: 'сегодня',
  yesterday: 'вчера',
  justNow: 'только что',
  /** «сегодня в 14:00» */
  at: 'в',
  andMore: 'и\u00A0ещё',
  /** After the names of the items and a colon, before a moment. The words fit every item, whatever its gender is. */
  counted: 'считали',
  countedLast: 'последний раз считали',
  chooseEarlier: 'Если привезли раньше, выберите «Раньше» и укажите время: иначе товар посчитается дважды.',
  opened: 'начальный остаток ввели',
  inOpening: 'Если привезли раньше, товар в нём уже есть: уберите его из приёмки.',
  begun: 'начали учитывать',
  beforeOpening: 'Если привезли раньше, товар уже в начальном остатке: уберите его из приёмки.',
  /** There is nothing in the receipt besides these items. */
  nothingElse: 'Других товаров здесь нет, тогда приёмка не нужна.',
  /** Beside the button of a receipt with several lines: the hint itself stands above all of them. */
  lookAtHint: 'Посмотрите наверху «Когда привезли»',
  /** Before the moment, in the recorded receipt. */
  came: 'Привезли',
  countedSince: 'Потом товар считали',
  notIncreased: 'Остаток на складе\u00A0— по этому подсчёту, приёмка его не увеличила.',
} as const;

export const momentMistakes = {
  missing: 'Введите день и время, когда привезли товар',
  /** The browser tells no more about a day that is only half typed or that no month has. */
  incomplete: 'Такого дня нет, или время введено не целиком',
  old: 'Проверьте год',
} as const;

/** `now`: the day and the time of the server. The clock of the phone may say something else. */
export function describeAhead(now: string): string {
  return `Это время ещё не наступило: сейчас ${now}`;
}

/** The lines of an order may come on top of what has been typed. */
export function describeTooLong(lines: number): string {
  return `В одной приёмке не больше 200 строк, а здесь ${lines}. Удалите лишние и запишите их следующей приёмкой.`;
}

/** The draft was begun before another warehouse was chosen. */
export function describeForeignDraft(warehouseName: string): string {
  return `Это черновик для склада «${warehouseName}». На странице «Склад» сейчас выбран другой. Проверьте склад, прежде чем отправлять.`;
}

interface DocumentTexts extends FateTexts {
  readonly heading: string;
  readonly explanation: string;
  readonly user: string;
  readonly send: string;
  readonly recorded: string;
  readonly next: string;
}

export const documentTexts: Readonly<Record<DocumentKind, DocumentTexts>> = {
  goods_receipt: {
    heading: 'Приёмка',
    explanation: 'Запишите то, что привезли на самом деле.',
    user: 'Кто принимает',
    send: 'Принять',
    recorded: 'Приёмка записана',
    next: 'Принять ещё',
    notSent: 'Ничего не отправлено. Всё введённое осталось, его можно менять. Когда связь вернётся, нажмите «Принять» ещё раз.',
    unknown:
      'Неизвестно, записана ли приёмка. Нажмите «Повторить отправку»: повторять безопасно, дважды она не посчитается. До ответа изменить её нельзя.',
    unknownWithoutForm: 'Отправленная приёмка сохранена в этой вкладке. Когда связь вернётся, её можно будет безопасно повторить.',
  },
  stocktake: {
    heading: 'Начальный остаток',
    explanation: 'Запишите, сколько товара лежит на складе сейчас и по какой цене он куплен. Для каждого товара это делают один раз.',
    user: 'Кто считает',
    send: 'Записать',
    recorded: 'Начальный остаток записан',
    next: 'Ввести ещё',
    notSent: 'Ничего не отправлено. Всё введённое осталось, его можно менять. Когда связь вернётся, нажмите «Записать» ещё раз.',
    unknown:
      'Неизвестно, записан ли начальный остаток. Нажмите «Повторить отправку»: повторять безопасно, дважды он не посчитается. До ответа изменить его нельзя.',
    unknownWithoutForm: 'Отправленный начальный остаток сохранён в этой вкладке. Когда связь вернётся, его можно будет безопасно повторить.',
  },
};

export const refusalTexts = {
  ...commonRefusals,
  not_first_stocktake: {
    heading: 'Начальный остаток уже нельзя ввести',
    explanation:
      'У какого-то из этих товаров на складе уже есть движения. Ничего не записано. Посмотрите на странице «Склад», какие товары там есть, и удалите их отсюда.',
  },
  before_first_stocktake: {
    heading: 'Приёмка раньше начального остатка',
    explanation:
      'Ничего не записано. Какой-то товар начали учитывать позже, чем привезли, и в начальном остатке он уже есть. Какой, видно ниже или в журнале. Уберите его из приёмки, а если других нет, нажмите «Очистить форму». Если время неверное, исправьте его.',
  },
  not_found: {
    heading: 'Склада, товара или заказа больше нет',
    explanation: 'Ничего не записано. Выберите склад, заказ и товары заново.',
  },
  order_of_another_warehouse: {
    heading: 'Этот заказ — для другого склада',
    explanation: 'Ничего не записано. Выберите склад, на который заказывали, или примите товар без заказа.',
  },
} as const satisfies RefusalTexts;

export const choiceMistakes = {
  user: userMistake,
  warehouse: 'Выберите склад',
  missing: 'Выберите товар',
  repeated: 'Этот товар уже есть выше',
} as const;
