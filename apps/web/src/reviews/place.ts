import { z } from 'zod';

/** A warehouse, and where it is. */
export const placeSchema = z.object({
  warehouseId: z.string(),
  warehouseName: z.string(),
  /** Null for a warehouse of the whole group. A page that is newer than its server does without this and the city. */
  venueId: z.string().nullable().optional(),
  venueName: z.string().nullable(),
  /** Null also if the group has only one city. */
  cityName: z.string().nullable().optional(),
});
export type Place = z.infer<typeof placeSchema>;

/** «Кухня, Самовар на Набережной, Лесногорье»: from the nearest to the farthest, without what there is not. */
export function listPlace(...names: readonly (string | null | undefined)[]): string {
  return names.filter((name) => name !== null && name !== undefined && name !== '').join(', ');
}

export function describePlace({ warehouseName, venueName, cityName }: Pick<Place, 'warehouseName' | 'venueName' | 'cityName'>): string {
  return listPlace(warehouseName, venueName, cityName);
}
