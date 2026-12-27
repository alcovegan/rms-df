import { commonRefusals, type FateTexts, type NoticeText, type RefusalTexts, sendingTexts } from '../forms/texts.ts';

/** No word says why something is missing: nobody knows. And it is no part of the overspend. */
const WHAT_IT_IS = 'Посчитали меньше, чем должно быть по учёту. В переплату это не входит.';

export const cardTexts = {
  heading: 'Недостача',
  explanation: WHAT_IT_IS,
  look: 'Посмотреть',
  lookAtAll: 'Посмотреть все',
  loading: 'Загружаем недостачи…',
  /** The day of the last count follows. */
  nothing: 'Неразобранных недостач нет, последний раз считали',
  neverCounted: 'Товар ещё не считали. Посчитайте, и RMS покажет, чего не хватает.',
  count: 'Посчитать товар',
  tryAgain: 'Страница спросит ещё раз сама.',
  olderData: 'Недостачи не обновились, здесь то, что загружено раньше.',
} as const;

/** Instead of the card, while the rest of the page stands. */
export const cardTroubles = {
  'server-down': 'Недостачи не загрузились: сервер не отвечает.',
  'database-down': 'Недостачи не загрузились: база данных недоступна.',
} as const;

export const shortageTexts = {
  missing: 'не хватает',
  /** «с 12 по 26 декабря», «за 26 декабря» */
  from: 'с',
  to: 'по',
  onDay: 'за',
  fromBeginning: 'с начала учёта,',
  lessThanKopeck: 'меньше\u00A0копейки',
  /** The day and the quantity stand between them. */
  previousCount: 'При прошлом подсчёте,',
  nextCount: 'При следующем подсчёте,',
  wasMore: 'было на',
  thanBooks: 'больше, чем по учёту.',
  /** What is left of the shortage after these surpluses follows. */
  together: 'Вместе',
  withPrevious: 'с прошлым подсчётом',
  withNext: 'со следующим подсчётом',
  withBoth: 'с прошлым и следующим подсчётом',
  nothingMissing: 'недостачи нет',
  maybe: 'Возможно, ошиблись числом или поздно записали приёмку.',
  changed: 'После разбора изменилась, была',
  reviewed: 'Разбирали',
} as const;

export const listTexts = {
  heading: 'Недостачи',
  explanation: WHAT_IT_IS,
  toMorning: 'К утреннему экрану',
  loading: 'Загружаем недостачи…',
  olderData: 'Ниже — то, что загружено раньше.',
  user: 'Кто разобрал',
  chooseUser: sendingTexts.chooseUser,
  goneFromList: sendingTexts.goneFromList,
  meaning:
    'Посмотрели недостачу, и больше делать с ней ничего не нужно? Выберите её и отметьте разобранной. Она уйдёт из списка, запись останется в журнале. Остатки на складе и деньги не изменятся.',
  chooseAll: 'Выбрать все',
  counted: 'Считали',
  /** In the row of one that was chosen until then. */
  quantityChanged: 'Количество изменилось, посмотрите ещё раз',
  openResult: 'Открыть итог',
  chosen: 'Выбрано',
  worth: 'на',
  sum: 'сумму',
  send: 'Отметить разобранными',
  asAnother: 'Отправить как новый разбор',
  clear: 'Снять выбор',
  mistakes: sendingTexts.mistakes,
  nothingChosen: 'Выберите хотя бы одну недостачу',
  tooMany: 'За один раз можно отметить не больше 200 недостач. Снимите выбор с остальных.',
  /** The number follows. */
  done: 'Отмечено:',
  inJournal: 'Запись в журнале.',
  openJournal: 'Открыть журнал',
  countGoods: 'Посчитать товар',
  userMistake: 'Выберите, кто разобрал',
} as const;

export const allReviewedText: NoticeText = {
  heading: 'Все недостачи разобраны',
  explanation: 'Запись о разборе — в журнале. Остатки на складе и деньги не изменились.',
};

export const nothingMissingText = {
  heading: 'Неразобранных недостач нет',
  /** The day follows. */
  lastCount: 'Последний раз считали',
} as const;

export const neverCountedText: NoticeText = {
  heading: 'Товар ещё не считали',
  explanation: 'Посчитайте, сколько товара лежит на складе. RMS сравнит это с учётом и покажет здесь, чего не хватает.',
};

export const reviewFate: FateTexts = {
  notSent: 'Ничего не отправлено. Выбор остался. Когда связь вернётся, нажмите «Отметить разобранными» ещё раз.',
  unknown: 'Неизвестно, записан ли разбор. Нажмите «Повторить отправку»: повторять безопасно, дважды он не запишется. До ответа изменить выбор нельзя.',
  unknownWithoutForm: 'Отправленный разбор сохранён в этой вкладке. Когда связь вернётся, его можно будет безопасно повторить.',
};

export const reviewRefusals = {
  user_unknown: commonRefusals.user_unknown,
  recorded_differently: {
    heading: 'Под этим номером уже записан другой разбор',
    explanation: 'Так бывает, если страницу открыли в двух вкладках. Выбранное осталось: отправьте его как новый разбор.',
  },
  changed_meanwhile: {
    heading: 'Список изменился',
    explanation:
      'Какую-то из выбранных недостач уже разобрали, или теперь не хватает другого количества. Ничего не записано. Ниже свежий список: всё, что не изменилось, осталось выбранным. Проверьте его и отправьте ещё раз.',
  },
  not_found: {
    heading: 'Такой недостачи больше нет',
    explanation: 'Ничего не записано. Ниже свежий список. Проверьте выбранное и отправьте ещё раз.',
  },
  invalid_request: {
    heading: 'RMS не приняла разбор',
    explanation: 'Ничего не записано. Загрузите страницу заново и отправьте ещё раз. Если не поможет, сообщите тому, кто настраивает систему.',
  },
} as const satisfies RefusalTexts;
