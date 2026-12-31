/** Characters of a name of a city, a brand, a legal entity, a venue or a warehouse. */
export const LONGEST_NAME = 100;
export const LONGEST_ADDRESS = 200;

export type TextProblem = 'missing' | 'too_long' | 'unreadable';

const CONTROL_CHARACTER = /\p{Cc}/u;

/** As it was typed, but without spaces around it and with one space between words. */
export function tidyText(text: string): string {
  return text.normalize().trim().replaceAll(/\s+/gu, ' ');
}

/** What is wrong with a name or an address, or nothing if it is right. The page tells a person about it, the server refuses it. */
export function findTextProblem(text: string, longest: number): TextProblem | undefined {
  if (CONTROL_CHARACTER.test(text)) return 'unreadable';
  const { length } = Array.from(tidyText(text));
  if (length === 0) return 'missing';
  return length > longest ? 'too_long' : undefined;
}

/** Equal for names that a person takes for the same one. The unique indexes of the database compare in the same way. */
export function comparableName(name: string): string {
  return tidyText(name).toLowerCase().replaceAll('ё', 'е');
}

export function isSameName(one: string, other: string): boolean {
  return comparableName(one) === comparableName(other);
}
