import type { NoticeText, RefusalTexts } from '../forms/texts.ts';
import { commonReviewRefusals, type ReviewPageTexts } from '../reviews/texts.ts';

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
  neverCounted: 'Товар ещё не считали.',
  /** In a part of the group: elsewhere somebody may have counted. */
  neverCountedHere: 'Инвентаризаций не было: товар здесь ещё не считали.',
  /** After either of the two, for somebody who can. */
  countIt: 'Посчитайте, и RMS покажет, чего не хватает.',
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

const reviewRefusals = {
  ...commonReviewRefusals,
  changed_meanwhile: {
    heading: 'Список изменился',
    explanation:
      'Какую-то из выбранных недостач уже разобрали, или теперь не хватает другого количества. Ничего не записано. Ниже свежий список: всё, что не изменилось, осталось выбранным. Проверьте его и отправьте ещё раз.',
  },
  not_found: {
    heading: 'Такой недостачи больше нет',
    explanation: 'Ничего не записано. Ниже свежий список. Проверьте выбранное и отправьте ещё раз.',
  },
} as const satisfies RefusalTexts;

export const listTexts = {
  heading: 'Недостачи',
  headingOfPart: 'недостачи',
  explanation: WHAT_IT_IS,
  loading: 'Загружаем недостачи…',
  meaning: 'Отметьте то, что уже посмотрели. Оно уйдёт в журнал, снять отметку нельзя. Остатки и деньги не изменятся.',
  nothingChosen: 'Выберите хотя бы одну недостачу',
  tooMany: 'За один раз можно отметить не больше 200 недостач. Снимите выбор с остальных.',
  allReviewed: {
    heading: 'Все недостачи разобраны',
    explanation: 'Запись о разборе — в журнале. Остатки на складе и деньги не изменились.',
  },
  refusals: reviewRefusals,
  counted: 'Считали',
  /** In the row of one that was chosen until then. */
  quantityChanged: 'Количество изменилось, посмотрите ещё раз',
  openResult: 'Открыть итог',
  countGoods: 'Посчитать товар',
} as const satisfies ReviewPageTexts & Readonly<Record<string, unknown>>;

export const nothingMissingText = {
  heading: 'Неразобранных недостач нет',
  /** The day follows. */
  lastCount: 'Последний раз считали',
} as const;

/** What happens to a count stands at the end, and before it who makes one: the reader, or somebody else. */
const AFTER_COUNT = 'RMS сравнит это с учётом и покажет здесь, чего не хватает.';

/** `isOfPart`: in a part of the group. Elsewhere somebody may have counted. `who`: counts, if the reader cannot. */
export function describeNeverCounted(isOfPart: boolean, who: string | undefined): NoticeText {
  if (isOfPart) return { heading: 'Инвентаризаций не было', explanation: `Товар здесь ещё не считали. ${who ?? 'Посчитайте, сколько его лежит на складе.'} ${AFTER_COUNT}` };
  return { heading: 'Товар ещё не считали', explanation: `${who ?? 'Посчитайте, сколько товара лежит на складе.'} ${AFTER_COUNT}` };
}
