/**
 * Spaces of every kind, brackets, dots and dashes. The invisible marks at the end come along when a number is copied from
 * the contacts of a phone.
 */
const SEPARATORS = /[\s().\-\u2010-\u2015\u2212\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;
/** With the code of the country or without it: `8` is what Russians dial instead of it. */
const RUSSIAN = /^(?:[78](\d{10})|(9\d{9}))$/;
/** A code of a country never begins with a zero. */
const INTERNATIONAL = /^\+[1-9]\d{7,14}$/;
const RUSSIAN_CODE = '+7';
const WHOLE_RUSSIAN = /^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/;

/**
 * The one spelling in which a phone number is kept, `+79001234567`, however a person has written it. Undefined if it is no
 * phone number.
 */
export function readPhone(text: string): string | undefined {
  const digits = text.replaceAll(SEPARATORS, '');
  const [, withCode, withoutCode] = RUSSIAN.exec(digits) ?? [];
  const national = withCode ?? withoutCode;
  if (national !== undefined) return `${RUSSIAN_CODE}${national}`;
  if (!INTERNATIONAL.test(digits)) return undefined;
  // A digit is missing or there is one too many: it would be a number that nobody has.
  return digits.startsWith(RUSSIAN_CODE) && !WHOLE_RUSSIAN.test(digits) ? undefined : digits;
}

/** A kept number the way a person reads it: `+7 900 123-45-67`. Of other countries nobody here knows the groups. */
export function formatPhone(phone: string): string {
  return phone.replace(WHOLE_RUSSIAN, '+7 $1 $2-$3-$4');
}
