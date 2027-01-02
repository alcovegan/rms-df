import { commonRefusals, type FateTexts, type NoticeText, type RefusalTexts, sendingTexts } from '../forms/texts.ts';
import { closedTexts } from '../texts.ts';
import type { SentCorrection } from './correction-form.ts';

export const correctionTexts = {
  ...sendingTexts,
  heading: 'Исправление цены',
  explanation: 'Прежняя цена останется в журнале. Остатки и заготовки из этого товара рассчитаются заново.',
  loading: 'Загружаем документ…',
  price: 'Цена',
  now: 'Сейчас',
  recordedBy: 'Автор:',
  unchanged: 'Измените хотя бы одну цену',
  changedSince: 'Пока вы вводили цены, документ исправил кто-то другой. Рядом с полями — цены, которые действуют сейчас, введённое вами осталось. Проверьте их, прежде чем отправлять.',
  send: 'Исправить цену',
  asAnother: 'Отправить как новое исправление',
  recorded: 'Цена исправлена',
  averages: 'Средняя цена на складе до исправления и после:',
  nothingFollows: 'Стоимость остатков от этого не изменилась.',
  before: 'Была',
  after: 'Стала',
  noPrice: 'нет остатка',
  openJournal: 'Открыть журнал',
  openStock: 'Открыть склад',
} as const;

export const kindNames: Readonly<Record<SentCorrection['kind'], string>> = {
  goods_receipt: 'Приёмка',
  stocktake: 'Начальный остаток',
};

export const nothingToCorrect: Readonly<Record<'cooking' | 'stock_count' | 'unknown' | 'closed', NoticeText>> = {
  cooking: {
    heading: 'Здесь нет цены, которую можно исправить',
    explanation: 'Это приготовление: его цена складывается из цен ингредиентов. Исправьте цену в приёмке, и заготовка пересчитается сама.',
  },
  stock_count: {
    heading: 'Здесь нет цены, которую можно исправить',
    explanation: 'Это инвентаризация: в ней только количество. Если его ввели неверно, посчитайте товар ещё раз. Если неверна цена, исправьте её в приёмке.',
  },
  unknown: {
    heading: 'Документ не найден',
    explanation: 'Возможно, адрес скопирован не целиком.',
  },
  closed: closedTexts.closed,
};

/** After «Документ не найден», for whoever has a journal. */
export const findInJournal = 'Откройте журнал и нажмите «Исправить цену» у нужной приёмки.';

export const correctionFate: FateTexts = {
  notSent: 'Ничего не отправлено. Всё введённое осталось, его можно менять. Когда связь вернётся, нажмите «Исправить цену» ещё раз.',
  unknown:
    'Неизвестно, записано ли исправление. Нажмите «Повторить отправку»: повторять безопасно, дважды оно не запишется. До ответа изменить его нельзя.',
  unknownWithoutForm: 'Отправленное исправление сохранено в этой вкладке. Когда связь вернётся, его можно будет безопасно повторить.',
};

export const correctionRefusals = {
  ...commonRefusals,
  recorded_differently: {
    heading: 'Под этим номером уже записано другое',
    explanation:
      'Так бывает, если страницу открыли в двух вкладках. Посмотрите в журнале, нет ли там этого исправления. Если есть, нажмите «Очистить форму». Если нет, отправьте его как новое: введённое останется.',
    withoutJournal: 'Так бывает, если страницу открыли в двух вкладках. Загрузите страницу заново: рядом с полями будут цены, которые действуют сейчас.',
  },
  changed_meanwhile: {
    heading: 'Документ уже исправил кто-то другой',
    explanation:
      'Ничего не записано. Рядом с полями — цены, которые действуют сейчас, введённое вами осталось. Проверьте их и нажмите «Исправить цену» ещё раз.',
  },
  not_found: {
    heading: 'Документа больше нет',
    explanation: 'Ничего не записано. Откройте журнал и найдите нужный документ.',
    withoutJournal: 'Ничего не записано. Проверьте адрес страницы.',
  },
} as const satisfies RefusalTexts;
