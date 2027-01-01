import { commonRefusals, type FateTexts, type NoticeText, type RefusalTexts, sendingTexts } from '../forms/texts.ts';

/** The same on every page on which people choose what they have looked at. */
export const reviewTexts = {
  toMorning: 'К утреннему экрану',
  olderData: 'Ниже — то, что загружено раньше.',
  user: 'Кто разобрал',
  chooseUser: sendingTexts.chooseUser,
  goneFromList: sendingTexts.goneFromList,
  chooseAll: 'Выбрать все',
  send: 'Отметить разобранными',
  asAnother: 'Отправить как новый разбор',
  clear: 'Снять выбор',
  mistakes: sendingTexts.mistakes,
  userMistake: 'Выберите, кто разобрал',
  /** The number follows. */
  done: 'Отмечено:',
  inJournal: 'Запись в журнале.',
  openJournal: 'Открыть журнал',
} as const;

export const worthTexts = {
  lessThanKopeck: 'меньше\u00A0копейки',
  for: 'на',
  forSum: 'на сумму',
  chosen: 'Выбрано',
} as const;

/** What a page says about the things that are reviewed on it. */
export interface ReviewPageTexts {
  readonly heading: string;
  /** After the name of a part of the group and a colon. */
  readonly headingOfPart: string;
  readonly explanation?: string;
  readonly loading: string;
  /** What it means to mark something. */
  readonly meaning: string;
  readonly nothingChosen: string;
  readonly tooMany: string;
  readonly allReviewed: NoticeText;
  readonly refusals: RefusalTexts;
}

export const reviewFate: FateTexts = {
  notSent: 'Ничего не отправлено. Выбор остался. Когда связь вернётся, нажмите «Отметить разобранными» ещё раз.',
  unknown: 'Неизвестно, записан ли разбор. Нажмите «Повторить отправку»: повторять безопасно, дважды он не запишется. До ответа изменить выбор нельзя.',
  unknownWithoutForm: 'Отправленный разбор сохранён в этой вкладке. Когда связь вернётся, его можно будет безопасно повторить.',
};

/** Whatever was reviewed. */
export const commonReviewRefusals = {
  user_unknown: commonRefusals.user_unknown,
  recorded_differently: {
    heading: 'Под этим номером уже записан другой разбор',
    explanation: 'Так бывает, если страницу открыли в двух вкладках. Выбранное осталось: отправьте его как новый разбор.',
  },
  invalid_request: {
    heading: 'RMS не приняла разбор',
    explanation: 'Ничего не записано. Загрузите страницу заново и отправьте ещё раз. Если не поможет, сообщите тому, кто настраивает систему.',
  },
} as const satisfies RefusalTexts;
