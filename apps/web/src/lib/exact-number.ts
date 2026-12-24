import { z } from 'zod';

const EXACT_NUMBER = /^-?\d+(\.\d+)?$/;

/** Text of an exact number: a number of JavaScript could lose a kopeck. */
export type ExactNumber = `${number}`;

export const exactNumberSchema = z.custom<ExactNumber>((value) => typeof value === 'string' && EXACT_NUMBER.test(value));
