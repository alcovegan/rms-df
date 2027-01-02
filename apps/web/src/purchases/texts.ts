import { commonRefusals, type FateTexts, type RefusalTexts, sendingTexts } from '../forms/texts.ts';
import type { Unit } from '../stock/units.ts';
import { GROUP_COMMAND } from '../system/texts.ts';
import { whoDoesIt } from '../who-does-it.ts';

const perUnit: Readonly<Record<Unit, string>> = { kg: 'кг', l: 'л', piece: 'штуку' };

/** Parts of sentences like «Дороже на 10 ₽ за кг, всего на 95 ₽». */
export const differenceTexts = {
  perUnit,
  by: 'на',
  at: 'по',
  per: 'за',
  cameBy: 'Привезли на',
  less: 'меньше',
  more: 'больше',
  notCome: 'Не привезли',
  notOrdered: 'Не заказывали, а привезли',
  dearer: 'Дороже',
  cheaper: 'Дешевле',
  total: 'всего',
  lessThanKopeck: 'меньше чем на копейку',
  togetherDearer: 'Вместе дороже',
  togetherCheaper: 'Вместе дешевле',
  togetherSame: 'Вместе вышла та же сумма, что по договорным ценам',
  orderSum: 'За привезённое по заказу вышло',
  orderSame: 'За привезённое по заказу вышла та же сумма, что по договорным ценам',
  thanAgreed: 'чем по договорным ценам',
} as const;

export const purchasesTexts = {
  heading: 'Закупки',
  explanation: 'Сначала договариваются о цене, потом заказывают. Когда товар привезли, RMS показывает, чем он отличается от заказа.',
  /** For somebody who receives goods and sees no orders. */
  receiverExplanation: 'Когда привезли товар, запишите приёмку: что, сколько и по какой цене.',
  loading: 'Загружаем закупки…',
  olderData: 'Ниже — то, что загружено раньше.',
  toReceipt: 'Приёмка',
  order: 'Заказать',
  agree: 'Договорная цена',
  waiting: 'Ждём',
  nothingWaits: 'Всё, что заказали, уже привозили. Новых заказов нет.',
  received: 'Привезли',
  offAgreement: 'Вне договорённостей',
  offAgreementExplanation: 'Эти товары приняли без заказа, поэтому сравнить их не с чем. На складе они посчитаны как обычно.',
  asAgreed: 'Всё как договаривались',
  lineAsAgreed: 'Без отличий',
  receive: 'Принять',
  receiveRest: 'Принять остальное',
  orderedAt: 'Заказ от',
  receivedAt: 'Приёмка',
  ordered: 'Заказано',
  at: 'по',
  came: 'привезли',
  showMore: 'Показать ещё',
} as const;

export const nothingOrderedHeading = 'Заказов пока нет';

/** `whoAgrees`: with the suppliers, if the person cannot. */
export function describeNothingOrdered(mayOrder: boolean, whoAgrees: string | undefined): string {
  const why = 'Заказ нужен, чтобы сравнить его с тем, что привезут: столько ли и по той ли цене.';
  if (!mayOrder) return `${why} ${whoDoesIt.order}`;
  if (whoAgrees !== undefined) return `${why} ${whoAgrees} Когда она записана, нажмите «Заказать».`;
  return `${why} Начните с договорной цены: запишите, почём поставщик обещал товар. Потом нажмите «Заказать».`;
}

export const noSuppliersText = {
  heading: 'Сначала нужны поставщики',
  explanation: `В базе нет ни одного поставщика. Выполните в терминале команду ${GROUP_COMMAND}: она создаст учебную группу или добавит в неё недостающее. Страница обновится сама.`,
  /** For everybody else than an owner. */
  forOthers: 'В RMS пока нет ни одного поставщика. Сообщите владельцу. Когда поставщики появятся, страница обновится сама.',
} as const;

export const orderFormTexts = {
  ...sendingTexts,
  heading: 'Новый заказ',
  explanation: 'Запишите, что просите привезти. Остатки на складе изменит не заказ, а приёмка.',
  warehouse: 'Склад',
  chooseWarehouse: 'Выберите склад',
  supplier: 'Поставщик',
  chooseSupplier: 'Выберите поставщика',
  item: 'Товар',
  chooseItem: 'Выберите товар',
  chooseSupplierFirst: 'Сначала выберите поставщика',
  goneItem: 'Нет договорной цены',
  line: 'Строка',
  quantity: 'Количество',
  price: 'Договорились по',
  earlierPrice: 'было',
  priceGone: 'сейчас об этом товаре с этим поставщиком не договорились, поэтому заказать его нельзя.',
  agreeOrChoose: 'Запишите новую цену или выберите другой товар.',
  chooseAnother: 'Выберите другой товар.',
  addLine: 'Добавить товар',
  removeLine: 'Удалить строку',
  mostLines: 'В одном заказе не больше 200 строк. Остальное закажите следующим.',
  onlyAgreed: 'Заказать можно товары, о цене которых с этим поставщиком уже договорились.',
  agree: 'Записать договорную цену',
  noPrices: 'С этим поставщиком пока нет цен, поэтому заказать у него нечего.',
  agreeFirst: 'Сначала запишите, о какой цене договорились.',
  sum: 'Сумма',
  send: 'Заказать',
  asAnother: 'Оформить как новый заказ',
  loadingPrices: 'Загружаем новую цену…',
  waitForPrices: 'Подождите, сначала придёт новая цена',
  recorded: 'Заказ записан',
  notSentToSupplier: 'RMS не отправляет заказ поставщику. Позвоните ему или напишите сами.',
  next: 'Заказать ещё',
  openPurchases: 'Открыть закупки',
} as const;

export const orderFate: FateTexts = {
  notSent: 'Ничего не отправлено. Всё введённое осталось, его можно менять. Когда связь вернётся, нажмите «Заказать» ещё раз.',
  unknown:
    'Неизвестно, записан ли заказ. Нажмите «Повторить отправку»: повторять безопасно, дважды он не запишется. До ответа изменить его нельзя.',
  unknownWithoutForm: 'Отправленный заказ сохранён в этой вкладке. Когда связь вернётся, его можно будет безопасно повторить.',
};

export const orderRefusals = {
  ...commonRefusals,
  recorded_differently: {
    heading: 'Под этим номером уже записано другое',
    explanation:
      'Так бывает, если страницу открыли в двух вкладках. Посмотрите в закупках, нет ли там этого заказа. Если есть, нажмите «Очистить форму». Если нет, оформите его как новый: введённое останется.',
  },
  agreed_price_changed: {
    heading: 'Договорная цена изменилась',
    explanation: 'Ничего не записано. Проверьте новые цены ниже и, если они подходят, нажмите «Заказать» ещё раз.',
  },
  not_goods: {
    heading: 'Заготовку нельзя заказать',
    explanation: 'Ничего не записано. Заготовки делает кухня, а у поставщика заказывают товары. Уберите заготовку из заказа.',
  },
  not_found: {
    heading: 'Поставщика, склада или товара больше нет',
    explanation: 'Ничего не записано. Выберите их заново.',
  },
} as const satisfies RefusalTexts;

export const orderMistakes = {
  warehouse: 'Выберите склад',
  supplier: 'Выберите поставщика',
  missing: 'Выберите товар',
  noPrice: 'Нет договорной цены',
  repeated: 'Этот товар уже есть выше',
} as const;

export const priceFormTexts = {
  ...sendingTexts,
  heading: 'Договорная цена',
  explanation: 'Цена, о которой договорились с поставщиком. С ней RMS сравнит цену в приёмке. Первый и последний день входят в срок.',
  supplier: 'Поставщик',
  chooseSupplier: 'Выберите поставщика',
  item: 'Товар',
  chooseItem: 'Выберите товар',
  price: 'Цена',
  validFrom: 'Действует с',
  validTo: 'Действует до (включительно)',
  noEnd: 'Если последнего дня нет, оставьте пустым',
  now: 'Сейчас действует',
  later: 'Потом',
  from: 'с',
  to: 'по',
  withoutEnd: 'без последнего дня',
  inclusive: 'включительно',
  valid: 'Действует',
  asking: 'Узнаём, какая цена действует сегодня…',
  today: 'Сегодня действует',
  noPrice: 'Сейчас об этом товаре с этим поставщиком не договорились.',
  send: 'Записать цену',
  asAnother: 'Записать как новую цену',
  recorded: 'Договорная цена записана',
  next: 'Записать ещё одну',
  openPurchases: 'Открыть закупки',
} as const;

export const priceFate: FateTexts = {
  notSent: 'Ничего не отправлено. Всё введённое осталось, его можно менять. Когда связь вернётся, нажмите «Записать цену» ещё раз.',
  unknown:
    'Неизвестно, записана ли цена. Нажмите «Повторить отправку»: повторять безопасно, дважды она не запишется. До ответа изменить её нельзя.',
  unknownWithoutForm: 'Отправленная цена сохранена в этой вкладке. Когда связь вернётся, её можно будет безопасно повторить.',
};

export const priceRefusals = {
  ...commonRefusals,
  recorded_differently: {
    heading: 'Под этим номером уже записано другое',
    explanation:
      'Так бывает, если страницу открыли в двух вкладках. Посмотрите в журнале, нет ли там этой цены. Если есть, нажмите «Очистить форму». Если нет, запишите её как новую: введённое останется.',
  },
  not_goods: {
    heading: 'Заготовку не покупают',
    explanation: 'Ничего не записано. Заготовки делает кухня, а договариваются о цене товаров. Выберите товар.',
  },
  not_found: {
    heading: 'Поставщика или товара больше нет',
    explanation: 'Ничего не записано. Выберите их заново.',
  },
} as const satisfies RefusalTexts;

export const priceFormMistakes = {
  supplier: 'Выберите поставщика',
  item: 'Выберите товар',
  beforeFirst: 'Последний день раньше первого',
} as const;

/** Said before a price is recorded. Days and prices are texts already. */
export function describeReplaced(day: string, earlier: string): string {
  return `С ${day} новая цена заменит прежнюю, ${earlier}. Заказы, которые уже записаны, не изменятся.`;
}

export function describeStaying(item: string, day: string, price: string): string {
  return `${item}: с ${day} действует ${price}, и так и останется. Новая цена её не заменит, потому что начинается раньше.`;
}

interface GapTexts {
  readonly item: string;
  readonly lastDay: string;
  readonly from: string;
  readonly until: string | undefined;
  readonly earlier: string | undefined;
}

export function describeGap({ item, lastDay, from, until, earlier }: GapTexts): string {
  return [
    `${item}: последний день новой цены — ${lastDay}. С ${from}${until === undefined ? '' : ` и до ${until}`} договорной цены не будет, и заказать этот товар у поставщика будет нельзя.`,
    ...(earlier === undefined ? [] : [`Прежняя цена, ${earlier}, сама не вернётся.`]),
    'Чтобы заказывать дальше, запишите новую цену.',
  ].join(' ');
}

/** Said after a price is recorded. */
export function describeNothingToday(item: string): string {
  return `Сегодня о цене товара «${item}» с этим поставщиком не договорились, заказать его сейчас нельзя.`;
}

/** In a receipt. */
export const orderChoiceTexts = {
  order: 'По заказу',
  today: 'сегодня',
  more: 'и ещё',
  allCame: 'всё уже привезли',
  withoutOrder: 'Без заказа',
  goneOrder: 'Заказ не найден',
  offAgreement: 'Без заказа приёмка будет помечена «вне договорённостей»: сравнить её не с чем. Принять товар это не мешает.',
  waitingHere: 'На этот склад ждут заказы. Если привезли один из них, выберите его.',
  count: 'Впишите, сколько привезли на самом деле и по какой цене. Чего в машине нет, то удалите из списка.',
  orderOf: 'Заказ от',
  ordered: 'Заказано',
  agreed: 'договорились по',
  alreadyCame: 'уже привезли',
  notOrdered: 'Этого не заказывали',
  notCome: 'Не привезли',
  restNotCome: 'Остальное не привезли',
  returnLine: 'Вернуть в список',
  returnShort: 'Вернуть',
  compared: 'Сравнили с заказом',
  loading: 'Сравниваем с заказом…',
  recordedOffAgreement: 'Заказа не было, поэтому приёмка помечена «вне договорённостей».',
  begin: 'Начать приёмку этого заказа',
  unknownOrder: 'Такого заказа нет. Проверьте ссылку или выберите заказ ниже. Принять товар можно и без заказа.',
  alreadyReceived: 'Приёмка по этому заказу уже записана',
  maybeTheSame: 'Если это та же поставка, второй раз принимать её не нужно. Если привезли ещё, нажмите «Принять» ещё раз.',
  openPurchases: 'Открыть закупки',
} as const;

/** «Принять» was pressed while another receipt was half written. */
export function describePostponedOrder(supplierName: string): string {
  return `Ниже ваш черновик другой приёмки, он не пропал. Поэтому заказ «${supplierName}» пока не открыт. Допишите и отправьте черновик или начните приёмку заказа: тогда черновик удалится.`;
}
