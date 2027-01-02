import { z } from 'zod';

export const cityNameSchema = z.string().nullable().describe('Null if it belongs to no venue, and if everything that the person sees is in one city');

export const placeSchema = z.object({
  warehouseId: z.uuid(),
  warehouseName: z.string(),
  venueId: z.uuid().nullable().describe('Null for a warehouse of the whole group'),
  venueName: z.string().nullable().describe('Null for a warehouse of the whole group'),
  cityName: cityNameSchema,
});
