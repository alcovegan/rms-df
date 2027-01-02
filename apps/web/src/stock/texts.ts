import { commonRefusals, type FateTexts, type NoticeText, type RefusalTexts, sendingTexts } from '../forms/texts.ts';
import { GROUP_COMMAND } from '../system/texts.ts';
import { whoDoesIt } from '../who-does-it.ts';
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
export const belowZeroHeading = 'Продано больше, чем записано';

/** What the person may do at this warehouse. */
export interface StockRights {
  readonly mayReceive: boolean;
  /** Cooking, counting and the opening balance. */
  readonly mayKeep: boolean;
}

export function describeBelowZero({ mayReceive, mayKeep }: StockRights): string {
  const why = 'Касса продала блюда, на которые по записям не хватило продуктов. Скорее всего, приёмку или приготовление ещё не записали.';
  if (mayReceive && mayKeep) return `${why} Запишите их, а в приёмке укажите, когда привезли товар: остаток исправится сам.`;
  if (mayReceive) return `${why} Если забыли приёмку, запишите её и укажите, когда привезли товар: остаток исправится сам. ${whoDoesIt.cooking}`;
  return `${why} ${whoDoesIt.receipt} ${whoDoesIt.cooking} Потом остаток исправится сам.`;
}

export const emptyStockHeading = 'Здесь пока ничего нет';

export function describeEmptyStock({ mayReceive, mayKeep }: StockRights): string {
  if (mayReceive && mayKeep) return 'Посчитайте, что лежит на складе, и введите начальный остаток. Если склад ещё пустой, сразу примите первый товар.';
  return `На этот склад ещё ничего не записали. ${whoDoesIt.opening}${mayReceive ? ' Если склад ещё пустой, сразу примите первый товар.' : ''}`;
}

/** For a role in a city where nothing has opened yet, or in a venue without a warehouse. */
export const noOwnVenuesText = {
  heading: 'Здесь пока пусто',
  explanation: 'Заведения и их склады добавляет владелец. Когда они появятся, эта страница покажет их сама.',
} as const;

export const noGroupText: NoticeText = {
  heading: 'Сначала нужна группа',
  explanation: `В базе не хватает складов или товаров. Выполните в терминале команду ${GROUP_COMMAND}: она создаст учебную группу или добавит в неё недостающее. Страница обновится сама.`,
};

export const formTexts = {
  ...sendingTexts,
  loading: 'Загружаем склады и товары…',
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
  /** Of several items some may have been counted earlier. */
  countedLast: 'последний подсчёт\u00A0—',
  /** A count takes an hour. What was brought meanwhile may not be in it, so the time alone decides nothing. */
  isItCounted: 'Этот привоз вошёл в подсчёт? Тогда выберите «Раньше» и укажите время до подсчёта. Если не вошёл, оставьте «Сейчас».',
  opened: 'начальный остаток ввели',
  openedLast: 'начальный остаток вводили, последний раз',
  /** After it stands what to do then. */
  ifInOpening: 'Если этот привоз в него вошёл,',
  ifNotKeepNow: 'Если не вошёл, оставьте «Сейчас».',
  begun: 'начали учитывать',
  cameBefore: 'время привоза раньше',
  ifInThatOpening: 'Если привоз вошёл в начальный остаток,',
  ifNotChooseNow: 'Если не вошёл, выберите «Сейчас».',
  /** With «Раньше» and a complete moment. */
  beforeCount: 'это до подсчёта',
  afterCount: 'это после подсчёта',
  last: 'последний\u00A0—',
  staysSame: 'остаток не изменится',
  addsUp: 'привоз прибавится к посчитанному',
  /** Below the empty field: nobody has to remember the minute. */
  whatMatters: 'Точное время не важно. Важно, до подсчёта или после.',
  /** Beside the button of a receipt with several lines: the hint itself stands above all of them. */
  lookAtHint: 'Посмотрите наверху «Когда привезли»',
  /** Before the moment, in the recorded receipt. */
  came: 'Привезли',
  countedSince: 'Потом товар считали',
  notIncreased: 'Остаток считается от этого подсчёта, приёмка его не увеличила. Если этот привоз тогда не посчитали,',
  countAgain: 'посчитайте товар ещё раз.',
  /** For whoever cannot count. */
  askToCount: 'скажите управляющему: товар считает он.',
} as const;

/** What a receipt loses if the goods were in the opening balance: some of its items, all of them, or all that came for an order. */
export type Removal = 'some' | 'all' | 'order';

export const removalTexts: Readonly<Record<Removal, string>> = {
  some: 'уберите товар из приёмки.',
  all: 'уберите товар: приёмка не нужна.',
  // Nobody can close an order, and it waits until something comes for it.
  order: 'уберите товар. Заказ останется в списке «Ждём».',
};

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
  readonly send: string;
  readonly recorded: string;
  readonly next: string;
}

export const documentTexts: Readonly<Record<DocumentKind, DocumentTexts>> = {
  goods_receipt: {
    heading: 'Приёмка',
    explanation: 'Запишите то, что привезли на самом деле.',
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
      'Ничего не записано. Какой-то товар начали учитывать позже, чем привезли. Если этот привоз уже вошёл в начальный остаток, уберите товар из приёмки, а если других нет, нажмите «Очистить форму». Если не вошёл, выберите «Сейчас».',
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

/** After `before_first_stocktake`: which item it is. The page may not know it itself. */
export const whichIsOpenedTexts = { below: 'Какой это товар, сказано ниже.', journal: 'Какой это товар, видно в журнале.' } as const;

export const choiceMistakes = {
  warehouse: 'Выберите склад',
  missing: 'Выберите товар',
  repeated: 'Этот товар уже есть выше',
} as const;
