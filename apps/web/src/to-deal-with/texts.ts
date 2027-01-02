import type { RefusalTexts } from '../forms/texts.ts';
import { commonReviewRefusals, type ReviewPageTexts } from '../reviews/texts.ts';

export const cardTexts = {
  heading: 'Разобрать сегодня',
  loading: 'Загружаем список «Разобрать сегодня»…',
  nothing: 'Разбирать нечего.',
  /** Beside an open shortage, or if nobody knows of one: that is told in a card of its own. */
  nothingElse: 'Больше разбирать нечего.',
  tryAgain: 'Страница спросит ещё раз сама.',
  olderData: 'Список не обновился, здесь то, что загружено раньше.',
  /** The number follows. */
  showMore: 'Показать ещё',
} as const;

/** Instead of the card, while the rest of the page stands. */
export const cardTroubles = {
  'server-down': 'Список «Разобрать сегодня» не загрузился: сервер не отвечает.',
  'database-down': 'Список «Разобрать сегодня» не загрузился: база данных недоступна.',
} as const;

/** Nobody says who is to blame: RMS knows only the numbers. The name follows a colon, so nobody has to decline it. */
export const rowTexts = {
  /** «Подорожало на 13,5 %: Куриное филе» */
  dearer: 'Подорожало на',
  /** How much dearer follows. */
  oneReceipt: 'Поставка вышла',
  severalReceipts: 'Поставки вышли',
  belowZero: 'по учёту меньше нуля',
  forgottenReceipt: 'Скорее всего, не записали приёмку.',
  forgottenCooking: 'Скорее всего, не записали приготовление.',
  notKnown: 'RMS не знает',
  dish: 'блюдо',
  namelessDish: 'блюдо без названия',
  code: 'код',
  fromTill: 'из кассы',
  /** The portions of the only dish and the sum follow. */
  sold: 'За 28 дней продали',
  /** Instead of it if there is neither a number of portions nor a sum. */
  wasSold: 'Есть в продажах за 28 дней',
  notCosted: 'себестоимость не посчитана.',
  /** There is no page for it yet. */
  tellSomebody: 'Сообщите тому, кто настраивает систему.',
  unknownTill: 'Касса, которой RMS не знает',
} as const;

export const riseTexts = {
  was: 'Было',
  now: 'стало',
  per: 'за',
  cameOut: 'вышло',
  dearerBy: 'дороже на',
  dearer: 'дороже',
  byLessThanKopeck: 'меньше чем на копейку',
  receiptOn: 'Поставка',
  since: 'с',
  supplier: 'Поставщик:',
  correct: 'Исправить цену',
} as const;

const refusals = {
  ...commonReviewRefusals,
  changed_meanwhile: {
    heading: 'Список изменился',
    explanation:
      'Какой-то из выбранных товаров уже разобрали, или его привезли ещё раз, или его цену исправили. Ничего не записано. Ниже свежий список: всё, что не изменилось, осталось выбранным. Проверьте его и отправьте ещё раз.',
  },
  not_found: {
    heading: 'Такой поставки больше нет',
    explanation: 'Ничего не записано. Ниже свежий список. Проверьте выбранное и отправьте ещё раз.',
  },
} as const satisfies RefusalTexts;

/** `mayCorrect`: the person can put a mistyped price right. */
export function describeMeaning(mayCorrect: boolean): string {
  return `Отметка уйдёт в журнал, снять её нельзя. Если цена введена с ошибкой, ${mayCorrect ? 'сначала исправьте её' : 'сначала её должен исправить управляющий'}. Следующую поставку RMS сравнит уже с новой ценой.`;
}

export const listTexts = {
  heading: 'Подорожавшие товары',
  headingOfPart: 'подорожавшие товары',
  loading: 'Загружаем подорожавшие товары…',
  meaning: describeMeaning(true),
  nothingChosen: 'Выберите хотя бы один товар',
  tooMany: 'За один раз можно отметить не больше 200 товаров. Снимите выбор с остальных.',
  allReviewed: {
    heading: 'Все подорожания разобраны',
    explanation: 'Запись о разборе — в журнале. Если следующая поставка окажется дороже этой больше чем на 10 %, товар снова появится здесь.',
  },
  refusals,
  /** In the row of one that was chosen until then. */
  changed: 'Цена или поставка изменилась, посмотрите ещё раз',
} as const satisfies ReviewPageTexts & Readonly<Record<string, unknown>>;

export const nothingDearerText = {
  heading: 'Подорожавших товаров нет',
  explanation: 'Если новая поставка окажется дороже прежней больше чем на 10 %, товар появится здесь.',
} as const;
