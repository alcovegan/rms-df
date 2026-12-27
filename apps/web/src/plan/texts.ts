import type { NumberProblem } from '@rms/domain';

import { commonRefusals, type FateTexts, type RefusalTexts, sendingTexts } from '../forms/texts.ts';

export const planTexts = {
  ...sendingTexts,
  heading: 'План фудкоста',
  explanation: 'План — какую часть выручки заведение может потратить на продукты. Если вышло больше, утренний экран покажет переплату.',
  loading: 'Загружаем заведение…',
  now: 'Сейчас действует план',
  none: 'Плана у этого заведения пока нет.',
  /** The day follows. */
  since: 'Новый план начнёт действовать со вчерашнего дня,',
  daysBefore: 'Более ранние дни останутся с прежним планом.',
  daysBeforeFirst: 'До этого дня плана не было, поэтому и более ранние дни RMS сравнит с ним.',
  mistyped: 'Если ошибётесь, сегодня же запишите правильный: он заменит этот.',
  user: 'Кто записывает',
  percent: 'План фудкоста, %',
  send: 'Записать',
  asAnother: 'Записать как новый план',
  toMorning: 'К утреннему экрану',
} as const;

export const percentMistakes: Readonly<Record<NumberProblem, string>> = {
  missing: 'Введите процент',
  not_a_number: 'Нужно число, например 27,5',
  negative: 'Не может быть меньше нуля',
  zero: 'Должен быть больше нуля',
  too_many_places: 'Не больше одного знака после запятой',
  too_large: 'Не может быть больше ста',
};

export const planFate: FateTexts = {
  notSent: 'План не отправлен. Всё введённое на месте, попробуйте ещё раз.',
  unknown: 'Неизвестно, записан ли план. Нажмите «Повторить отправку»: дважды он не запишется.',
  unknownWithoutForm: 'Неизвестно, записан ли план, который вы отправили. Как только связь вернётся, здесь появится кнопка «Повторить отправку».',
};

export const planRefusals: RefusalTexts = {
  ...commonRefusals,
  recorded_differently: {
    heading: 'Под этим номером уже записан другой план',
    explanation: 'Так бывает, если страницу открыли в двух вкладках. Посмотрите в журнале, какой план записан. Если нужен этот, запишите его как новый: введённое останется.',
  },
  not_found: {
    heading: 'Такого заведения больше нет',
    explanation: 'План не записан. Вернитесь к утреннему экрану и выберите заведение в списке.',
  },
};

export const unknownVenueTexts = {
  heading: 'Нет такого заведения',
  explanation: 'Проверьте адрес или выберите заведение на утреннем экране.',
} as const;
