import { z } from 'zod';

/** Who is signed in, as the server tells it. */
export const personSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.string(),
  /** `+79001234567`. Null if nobody has written it down. */
  phone: z.string().nullable(),
  isOwner: z.boolean(),
});
export type Person = z.infer<typeof personSchema>;

const MOST_INITIALS = 2;

/** «АВ» for «Анна Волкова». */
export function initialsOf(name: string): string {
  return name
    .split(/[\s-]+/u)
    .map((word) => Array.from(word)[0] ?? '')
    .filter((letter) => /[\p{L}\p{N}]/u.test(letter))
    .slice(0, MOST_INITIALS)
    .join('')
    .toUpperCase();
}
