import { z } from 'zod';

export const unitSchema = z.enum(['kg', 'l', 'piece']);
export type Unit = z.infer<typeof unitSchema>;

export const unitNames: Readonly<Record<Unit, string>> = { kg: 'кг', l: 'л', piece: 'шт' };
