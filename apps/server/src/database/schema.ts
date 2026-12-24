import { pgSchema } from 'drizzle-orm/pg-core';

/**
 * Tables of the product. The queue (`pgboss`) and the journal of migrations (`drizzle`) have schemas of their own, so
 * everything in this one belongs to us.
 */
export const rms = pgSchema('rms');
