import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { differenceSchema } from '../count/ask-count.ts';
import { roleNameSchema } from '../session/person.ts';
import { unitSchema } from '../stock/units.ts';

const amountSchema = z.object({ name: z.string(), unit: unitSchema, quantity: exactNumberSchema });
const priceSchema = z.object({ price: exactNumberSchema });
const factsSchema = z.object({
  id: z.string(),
  /** When it was recorded. */
  at: z.iso.datetime(),
  userName: z.string(),
});
/** `venueId`: null for a warehouse of the whole group. An older server does not tell it. */
const documentSchema = factsSchema.extend({ documentId: z.string(), happenedAt: z.iso.datetime(), warehouseName: z.string(), venueId: z.string().nullable().optional() });

const namesSchema = z.array(z.string());
/** A role at that time. Places that are closed to whoever asks are not in it. */
const placedRoleSchema = z
  .object({ role: roleNameSchema, wholeGroup: z.boolean(), cityNames: namesSchema, venueNames: namesSchema })
  .transform(({ cityNames, venueNames, ...role }) => ({ ...role, placeNames: [...cityNames, ...venueNames] }));

const byCommandSchema = { byCommand: z.literal(true).optional() };

/** As the addresses of the pages write it. */
const structureKindSchema = z.enum(['city', 'brand', 'legal_entity', 'venue', 'warehouse']).transform((kind) => (kind === 'legal_entity' ? 'legal-entity' : kind));

const entrySchema = z.discriminatedUnion('action', [
  documentSchema.extend({
    action: z.literal('goods_receipt_recorded'),
    /** From whom it was ordered, or null for an off-agreement purchase. Left out if nobody was asked about an order yet. */
    purchase: z.object({ supplierName: z.string() }).nullish(),
    lines: z.array(amountSchema.extend(priceSchema.shape)),
  }),
  documentSchema.extend({ action: z.literal('stocktake_recorded'), lines: z.array(amountSchema.extend(priceSchema.shape)) }),
  documentSchema.extend({
    action: z.literal('price_corrected'),
    /** Only those that have changed. */
    lines: z.array(amountSchema.extend({ ...priceSchema.shape, previousPrice: exactNumberSchema })),
  }),
  /** The lines are what has been taken. Nobody has written prices. */
  documentSchema.extend({ action: z.literal('cooking_recorded'), preparation: amountSchema, lines: z.array(amountSchema) }),
  /** What was counted, and what was missing or too much then. */
  documentSchema.extend({ action: z.literal('stock_count_recorded'), lines: z.array(amountSchema.extend(differenceSchema.shape)) }),
  /** Belongs to no warehouse and to no moment. */
  factsSchema.extend({
    action: z.literal('recipe_recorded'),
    /** What comes out of it: either of the two. */
    preparation: amountSchema.optional(),
    dish: z.object({ name: z.string(), portions: exactNumberSchema }).optional(),
    validFrom: z.iso.date(),
    lines: z.array(amountSchema),
  }),
  /** Neither an agreed price nor an order touches the stock, so neither has a moment of its own. */
  factsSchema.extend({
    action: z.literal('agreed_price_recorded'),
    supplier: z.object({ name: z.string() }),
    item: amountSchema.omit({ quantity: true }),
    price: exactNumberSchema,
    validFrom: z.iso.date(),
    /** Null: without an end. */
    validTo: z.iso.date().nullable(),
    lines: z.array(z.never()).default([]),
  }),
  factsSchema.extend({
    action: z.literal('purchase_order_recorded'),
    supplier: z.object({ name: z.string() }),
    warehouseName: z.string(),
    /** With the agreed prices. */
    lines: z.array(amountSchema.extend(priceSchema.shape)),
  }),
  /** Belongs to a venue and to no warehouse. */
  factsSchema.extend({
    action: z.literal('food_cost_target_recorded'),
    venue: z.object({ name: z.string() }),
    percent: exactNumberSchema,
    /** Null for the first one of the venue. */
    previousPercent: exactNumberSchema.nullable(),
    validFrom: z.iso.date(),
    lines: z.array(z.never()),
  }),
  /** Changes neither the stock nor its money. Every line is a shortage as it was then. */
  factsSchema.extend({
    action: z.literal('shortage_reviewed'),
    lines: z.array(amountSchema.extend({ cost: exactNumberSchema, warehouseName: z.string(), countedAt: z.iso.datetime() })),
  }),
  /** Changes neither prices nor the stock. Every line is a rise as it was then. */
  factsSchema.extend({
    action: z.literal('price_rise_reviewed'),
    lines: z.array(amountSchema.omit({ quantity: true }).extend({ warehouseName: z.string(), earlierPrice: exactNumberSchema, price: exactNumberSchema, extraCost: exactNumberSchema })),
  }),
  /** Belong to no warehouse and to no moment. The names are those of then. */
  factsSchema.extend({
    action: z.literal('structure_added'),
    kind: structureKindSchema,
    name: z.string(),
    /** Of a venue. */
    cityName: z.string().optional(),
    address: z.string().optional(),
    brandNames: z.array(z.string()).optional(),
    warehouseName: z.string().optional(),
    /** Of a brand, null if it belongs to no other one. */
    umbrellaBrandName: z.string().nullish(),
    /** Of a warehouse, null if it belongs to the whole group. */
    venueName: z.string().nullish(),
    lines: z.array(z.never()),
  }),
  factsSchema.extend({
    action: z.literal('structure_changed'),
    kind: structureKindSchema,
    /** The one before. */
    name: z.string(),
    changes: z.array(z.object({ field: z.enum(['name', 'address', 'city', 'umbrellaBrand']), from: z.string().nullable(), to: z.string().nullable() })),
    lines: z.array(z.never()),
  }),
  /** About the people themselves. `byCommand`: on the server, and then the person themself stands there as the author. */
  factsSchema.extend({ action: z.literal('user_added'), name: z.string(), position: z.string(), phone: z.string(), ...byCommandSchema, lines: z.array(z.never()) }),
  factsSchema.extend({
    action: z.literal('user_changed'),
    /** The one before. */
    name: z.string(),
    changes: z.array(z.object({ field: z.enum(['name', 'position', 'phone']), from: z.string().nullable(), to: z.string().nullable() })),
    ...byCommandSchema,
    lines: z.array(z.never()),
  }),
  /** Null: without a role, before or after. */
  factsSchema.extend({ action: z.literal('role_changed'), name: z.string(), earlier: placedRoleSchema.nullable(), now: placedRoleSchema.nullable(), ...byCommandSchema, lines: z.array(z.never()) }),
  /** The name is the one of whoever has got the link. */
  factsSchema.extend({ action: z.literal('invitation_given'), name: z.string(), ...byCommandSchema, lines: z.array(z.never()) }),
  factsSchema.extend({ action: z.literal('password_set'), lines: z.array(z.never()) }),
  /** The till has changed a shift that was closed. No person has done it. */
  factsSchema.extend({
    action: z.literal('shift_corrected'),
    userName: z.null(),
    shift: z.object({ id: z.string(), number: z.int(), accountingDay: z.iso.date().nullable() }),
    total: exactNumberSchema,
    previousTotal: exactNumberSchema,
    receiptCount: z.int(),
    previousReceiptCount: z.int(),
    lines: z.array(z.never()),
  }),
]);
const journalSchema = z.object({
  /** The newest first. */
  entries: z.array(entrySchema),
  /** Whether there are entries before the last one here. */
  hasOlder: z.boolean().default(false),
});

export type JournalEntry = z.infer<typeof entrySchema>;
export type JournalLine = JournalEntry['lines'][number];

/** Some neighbouring entries of the journal. */
export interface JournalPart {
  readonly entries: readonly JournalEntry[];
  readonly hasOlder: boolean;
}

/** The latest entries, or those before the entry with the given id. */
export function askJournal(request: typeof fetch, before?: string): Promise<ServerAnswer<JournalPart>> {
  const older = before === undefined ? '' : `?before=${encodeURIComponent(before)}`;
  return askServer(request, `/api/audit-log${older}`, journalSchema);
}
