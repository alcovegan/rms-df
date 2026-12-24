import type { NumberProblem } from '@rms/domain';

import { GROUP_COMMAND } from '../system/texts.ts';
import type { DocumentKind } from './entered-document.ts';
import type { Refusal } from './send-document.ts';

interface NoticeText {
  readonly heading: string;
  readonly explanation: string;
}

export const stockTexts = {
  heading: 'Склад',
  loading: 'Загружаем остатки…',
  warehouse: 'Склад',
  receive: 'Принять товар',
  open: 'Ввести начальный остаток',
  olderData: 'Ниже — то, что загружено раньше.',
} as const;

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
  loading: 'Загружаем людей, склады и товары…',
  warehouse: 'Склад',
  item: 'Товар',
  line: 'Строка',
  quantity: 'Количество',
  price: 'Цена',
  chooseUser: 'Выберите себя',
  chooseWarehouse: 'Выберите склад',
  chooseItem: 'Выберите товар',
  goneFromList: 'Больше нет в списке',
  addLine: 'Добавить товар',
  removeLine: 'Удалить строку',
  mostLines: 'В одном документе не больше 200 строк. Остальное запишите следующим.',
  sum: 'Сумма',
  sending: 'Записываем…',
  mistakes: 'Исправьте отмеченное красным',
  repeat: 'Повторить отправку',
  asAnother: 'Оформить как новый документ',
  clear: 'Очистить форму',
  before: 'Было',
  after: 'Стало',
  inStock: 'На складе',
  average: 'Средняя',
  openStock: 'Открыть склад',
} as const;

/** The draft was begun before another warehouse was chosen. */
export function describeForeignDraft(warehouseName: string): string {
  return `Это черновик для склада «${warehouseName}». На странице «Склад» сейчас выбран другой. Проверьте склад, прежде чем отправлять.`;
}

interface DocumentTexts {
  readonly heading: string;
  readonly explanation: string;
  readonly user: string;
  readonly send: string;
  readonly recorded: string;
  readonly next: string;
  /** Nobody has told the time for it, so it has not left the page. */
  readonly notSent: string;
  /** Nobody knows whether it is recorded. */
  readonly unknown: string;
  /** The same, while there is no form to repeat it from. */
  readonly unknownWithoutForm: string;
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

export const troubleHeadings = {
  'server-down': 'Сервер не отвечает',
  'database-down': 'База данных недоступна',
  /** After loading the page again nobody remembers what exactly went wrong. */
  forgotten: 'Нет ответа на отправку',
} as const;

export const refusalTexts: Readonly<Record<Refusal, NoticeText>> = {
  recorded_differently: {
    heading: 'Под этим номером уже записано другое',
    explanation:
      'Так бывает, если страницу открыли в двух вкладках. Посмотрите в журнале, нет ли там этого документа. Если есть, нажмите «Очистить форму». Если нет, оформите его как новый: введённое останется.',
  },
  not_first_stocktake: {
    heading: 'Начальный остаток уже нельзя ввести',
    explanation:
      'У какого-то из этих товаров на складе уже есть движения. Ничего не записано. Посмотрите на странице «Склад», какие товары там есть, и удалите их отсюда.',
  },
  before_first_stocktake: {
    heading: 'Приёмка раньше начального остатка',
    explanation:
      'Ничего не записано. Начальный остаток одного из товаров посчитали после того, как вы отправили приёмку. Скорее всего, привезённое в нём уже есть. Какой это товар, видно в журнале. Удалите его отсюда, а если других нет, нажмите «Очистить форму». Отправляйте ещё раз, только если товар привезли после подсчёта.',
  },
  user_unknown: {
    heading: 'RMS не знает этого человека',
    explanation: 'Ничего не записано. Выберите себя в списке ещё раз.',
  },
  not_found: {
    heading: 'Склада или товара больше нет',
    explanation: 'Ничего не записано. Выберите склад и товары заново.',
  },
  invalid_request: {
    heading: 'RMS не приняла документ',
    explanation: 'Ничего не записано. Проверьте числа и отправьте ещё раз. Если не поможет, сообщите тому, кто настраивает систему.',
  },
};

export const choiceMistakes = {
  user: 'Выберите, кто записывает',
  warehouse: 'Выберите склад',
  missing: 'Выберите товар',
  repeated: 'Этот товар уже есть выше',
} as const;

export const quantityMistakes: Readonly<Record<NumberProblem, string>> = {
  missing: 'Введите количество',
  not_a_number: 'Нужно число, например 9,5',
  negative: 'Не может быть меньше нуля',
  zero: 'Должно быть больше нуля',
  too_many_places: 'Не больше трёх знаков после запятой',
  too_large: 'Должно быть меньше миллиона',
};

export const priceMistakes: Readonly<Record<NumberProblem, string>> = {
  missing: 'Введите цену',
  not_a_number: 'Нужно число, например 360,50',
  negative: 'Не может быть меньше нуля',
  zero: 'Должна быть больше нуля',
  too_many_places: 'Не больше двух знаков после запятой',
  too_large: 'Должна быть меньше 10 миллионов',
};
