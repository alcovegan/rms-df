import type { NumberProblem } from '@rms/domain';

import type { DayMistake } from './entered-day.ts';
import type { Refusal } from './send.ts';

export interface NoticeText {
  readonly heading: string;
  readonly explanation: string;
}

/** Only the refusals that can happen to a form. */
export type RefusalTexts = Readonly<Partial<Record<Refusal, NoticeText & { /** For whoever has no journal to look into. */ readonly withoutJournal?: string }>>>;

/** What a form says about the thing that it sends. */
export interface FateTexts {
  /** Nobody has told the time for it, so it has not left the page. */
  readonly notSent: string;
  /** Nobody knows whether it is recorded. */
  readonly unknown: string;
  /** The same, while there is no form to repeat it from. */
  readonly unknownWithoutForm: string;
}

export const sendingTexts = {
  sending: 'Записываем…',
  mistakes: 'Исправьте отмеченное красным',
  repeat: 'Повторить отправку',
  asAnother: 'Оформить как новый документ',
  clear: 'Очистить форму',
  goneFromList: 'Больше нет в списке',
} as const;

export const troubleHeadings = {
  'server-down': 'Сервер не отвечает',
  'database-down': 'База данных недоступна',
  /** After loading the page again nobody remembers what exactly went wrong. */
  forgotten: 'Нет ответа на отправку',
} as const;

/** The role of the person does not open this any more, or the warehouse belongs to a venue that is not theirs any more. */
export const notAcceptedTexts = {
  heading: 'Запись не принята',
  explanation: 'Эта часть RMS вам больше не открыта. Введённое осталось здесь, покажите его владельцу.',
  /** It had been sent before, and no answer has come then. */
  wasUnknown: 'Неизвестно, записалась ли она раньше.',
} as const;

/** The same for everything that is recorded. */
export const commonRefusals = {
  recorded_differently: {
    heading: 'Под этим номером уже записано другое',
    explanation:
      'Так бывает, если страницу открыли в двух вкладках. Посмотрите в журнале, нет ли там этого документа. Если есть, нажмите «Очистить форму». Если нет, оформите его как новый: введённое останется.',
    withoutJournal:
      'Так бывает, если страницу открыли в двух вкладках. Посмотрите на странице «Закупки», нет ли там этой приёмки. Если есть, нажмите «Очистить форму». Если нет, оформите её как новый документ: введённое останется.',
  },
  invalid_request: {
    heading: 'RMS не приняла документ',
    explanation: 'Ничего не записано. Проверьте числа и отправьте ещё раз. Если не поможет, сообщите тому, кто настраивает систему.',
  },
} as const satisfies RefusalTexts;

export const dayMistakes: Readonly<Record<DayMistake, string>> = {
  day: 'Введите дату целиком',
  oldDay: 'Проверьте год',
};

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
