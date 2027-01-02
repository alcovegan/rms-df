import { DOCUMENT_KINDS, type DocumentKind, type GroupSection, type Scope } from '@rms/domain';
import { and, eq, inArray, or, type SQL, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { orEverything, pointOfSaleInScope, venueInScope, warehouseInScope } from '../access/scope.ts';
import {
  AUDIT_ACTIONS,
  auditLog,
  type AuditedRole,
  DOCUMENT_ACTIONS,
  documentLines,
  documents,
  documentVersions,
  priceRiseReviewLines,
  purchaseOrders,
  shiftVersions,
  shortageReviewLines,
  venues,
  warehouses,
} from '../database/schema.ts';
import type { View } from '../users/identify-user.ts';
import { personSeenBy } from '../users/stored-role.ts';
import { FIRST_VERSION } from './document-versions.ts';

/*
 * Who sees which entries of the journal. An entry has names and no venue, so where it belongs is asked of what it is about. Names
 * are never compared: they may have changed since, and two warehouses may have had the same one.
 */

type Action = (typeof AUDIT_ACTIONS)[number];

export function sectionOfDocument(kind: DocumentKind): GroupSection {
  return kind === 'goods_receipt' ? 'goods_receipts' : 'stock';
}

const { content } = auditLog;
/** Null if the entry is about something else. */
function idIn(...path: readonly [string, ...string[]]): SQL {
  return sql`(${content} #>> ${sql.param(path)}::text[])::uuid`;
}

/** `place` is left out for the whole group, and then nobody has to look. */
function exists(from: SQL, place: SQL | undefined): SQL | undefined {
  return place && sql`exists (select from ${from} and ${place})`;
}

function documentsSeenBy({ scope, sees }: View): SQL | undefined {
  const kinds = DOCUMENT_KINDS.filter((kind) => sees(sectionOfDocument(kind)));
  const isKind = kinds.length === DOCUMENT_KINDS.length ? undefined : inArray(documents.kind, kinds);
  return and(
    inArray(auditLog.action, [...DOCUMENT_ACTIONS]),
    exists(sql`${documents} where ${documents.id} = ${auditLog.documentId}`, isKind),
    exists(
      sql`${documentVersions} where ${documentVersions.documentId} = ${auditLog.documentId} and ${documentVersions.version} = ${FIRST_VERSION}`,
      warehouseInScope(documentVersions.warehouseId, scope),
    ),
  );
}

/** Of a shift the version in force says where it belongs. */
const SHIFT_IN_FORCE = sql`${shiftVersions} where ${shiftVersions.shiftId} = ${idIn('shift', 'id')}
  and not exists (select from ${shiftVersions} as newer where newer.shift_id = ${shiftVersions.shiftId} and newer.version > ${shiftVersions.version})`;
const COUNTS_OF_REVIEW = sql`${shortageReviewLines} join ${documentVersions} on ${documentVersions.documentId} = ${shortageReviewLines.documentId} and ${documentVersions.version} = ${FIRST_VERSION}
  where ${shortageReviewLines.reviewId} = ${idIn('shortageReviewId')}`;

/** An entry about people is seen by whoever sees that person in «Сотрудники». */
const PERSON = sql`coalesce(${idIn('addedUserId')}, ${idIn('changedUserId')}, ${idIn('invitedUserId')}, ${idIn('passwordOfUserId')}, ${idIn('userId')})`;

/** Of a role in the entry, `earlier` or `now`: what is left of it without the foreign places. The same two times if only those have changed. */
function ownPartOf(which: 'earlier' | 'now', scope: Scope): SQL {
  const isOurs = venueInScope(venues.id, scope);
  const own = (ids: 'cityIds' | 'venueIds', column: typeof venues.id | typeof venues.cityId): SQL =>
    sql`(select array_agg(place.id order by place.id) from jsonb_array_elements_text(${content} #> ${sql.param([which, ids])}::text[]) as place(id)
      where place.id::uuid in (select ${column} from ${venues} where ${orEverything(isOurs)}))`;
  return sql`(${content} #>> ${sql.param([which, 'role'])}::text[], ${content} #>> ${sql.param([which, 'wholeGroup'])}::text[], ${own('cityIds', venues.cityId)}, ${own('venueIds', venues.id)})`;
}

/** An entry with nothing new in it for the reader would only tell that something has changed elsewhere. */
function hasChangedFor(scope: Scope): SQL | undefined {
  return scope === 'group' ? undefined : sql`(${auditLog.action} <> 'role_changed' or ${ownPartOf('earlier', scope)} is distinct from ${ownPartOf('now', scope)})`;
}

interface Kind {
  readonly section: GroupSection;
  readonly actions: readonly Action[];
  /** Undefined: whoever sees the section sees it. */
  readonly place?: SQL | undefined;
}

function kindsOfOthers(view: View): Kind[] {
  const { scope } = view;
  return [
    { section: 'purchase_orders', actions: ['purchase_order_recorded'], place: exists(sql`${purchaseOrders} where ${purchaseOrders.id} = ${idIn('purchaseOrderId')}`, warehouseInScope(purchaseOrders.warehouseId, scope)) },
    { section: 'sales_and_shifts', actions: ['shift_corrected'], place: exists(SHIFT_IN_FORCE, pointOfSaleInScope(shiftVersions.pointOfSaleId, scope)) },
    { section: 'stock', actions: ['shortage_reviewed'], place: exists(COUNTS_OF_REVIEW, warehouseInScope(documentVersions.warehouseId, scope)) },
    { section: 'goods_receipts', actions: ['price_rise_reviewed'], place: exists(sql`${priceRiseReviewLines} where ${priceRiseReviewLines.reviewId} = ${idIn('priceRiseReviewId')}`, warehouseInScope(priceRiseReviewLines.warehouseId, scope)) },
    { section: 'cost', actions: ['food_cost_target_recorded'], place: venueInScope(idIn('venue', 'id'), scope) },
    { section: 'recipes', actions: ['recipe_recorded'] },
    { section: 'suppliers', actions: ['agreed_price_recorded'] },
    { section: 'group_structure', actions: ['structure_added', 'structure_changed'] },
    { section: 'employees_and_roles', actions: ['user_added', 'user_changed', 'invitation_given', 'password_set', 'role_changed'], place: and(personSeenBy(PERSON, view), hasChangedFor(scope)) },
  ];
}

/** Of a row of `audit_log`. Undefined: an owner sees all of them. An action that stands nowhere here is seen by nobody else. */
export function entriesSeenBy(view: View): SQL | undefined {
  if (view.isOwner) return undefined;
  const others = kindsOfOthers(view).filter(({ section }) => view.sees(section));
  return or(documentsSeenBy(view), ...others.map(({ actions, place }) => and(inArray(auditLog.action, [...actions]), place))) ?? sql`false`;
}

type Entry = Pick<typeof auditLog.$inferSelect, 'content'>;

interface OwnPlaces {
  readonly cityIds: ReadonlySet<string>;
  readonly venueIds: ReadonlySet<string>;
  readonly warehouseIds: ReadonlySet<string>;
  /** Of reviews from before their lines knew the warehouse: `<review>/<item>` if it was reviewed in a foreign one, maybe beside an own one. */
  readonly foreignItems: ReadonlySet<string>;
}

function keyOf(row: { readonly reviewId: string; readonly stockItemId: string }): string {
  return `${row.reviewId}/${row.stockItemId}`;
}

async function readForeignItems(api: NodePgDatabase, scope: ReadonlySet<string>, reviewIds: readonly string[]): Promise<ReadonlySet<string>> {
  const ids = [...reviewIds];
  const isForeign = (isOurs: SQL | undefined): SQL => sql`not (${isOurs ?? sql`true`})`;
  const [rises, shortages] = await Promise.all([
    api
      .select({ reviewId: priceRiseReviewLines.reviewId, stockItemId: priceRiseReviewLines.stockItemId })
      .from(priceRiseReviewLines)
      .where(and(inArray(priceRiseReviewLines.reviewId, ids), isForeign(warehouseInScope(priceRiseReviewLines.warehouseId, scope)))),
    api
      .select({ reviewId: shortageReviewLines.reviewId, stockItemId: documentLines.stockItemId })
      .from(shortageReviewLines)
      .innerJoin(documentVersions, and(eq(documentVersions.documentId, shortageReviewLines.documentId), eq(documentVersions.version, FIRST_VERSION)))
      .innerJoin(documentLines, and(eq(documentLines.documentVersionId, documentVersions.id), eq(documentLines.lineNumber, shortageReviewLines.lineNumber)))
      .where(and(inArray(shortageReviewLines.reviewId, ids), isForeign(warehouseInScope(documentVersions.warehouseId, scope)))),
  ]);
  return new Set([...rises, ...shortages].map(keyOf));
}

function reviewIdOf({ content: about }: Entry): string | undefined {
  if ('shortageReviewId' in about) return about.shortageReviewId;
  return 'priceRiseReviewId' in about ? about.priceRiseReviewId : undefined;
}

async function readOwnPlaces(api: NodePgDatabase, scope: ReadonlySet<string>, entries: readonly Entry[]): Promise<OwnPlaces> {
  const reviewIds = entries.flatMap((entry) => reviewIdOf(entry) ?? []);
  const [inCities, ownWarehouses, foreignItems] = await Promise.all([
    api.selectDistinct({ id: venues.cityId }).from(venues).where(venueInScope(venues.id, scope)),
    api.select({ id: warehouses.id }).from(warehouses).where(venueInScope(warehouses.venueId, scope)),
    reviewIds.length === 0 ? new Set<string>() : readForeignItems(api, scope, reviewIds),
  ]);
  return { cityIds: new Set(inCities.map(({ id }) => id)), venueIds: scope, warehouseIds: new Set(ownWarehouses.map(({ id }) => id)), foreignItems };
}

function withOwnPlacesOnly(role: AuditedRole | null, { cityIds, venueIds }: Pick<OwnPlaces, 'cityIds' | 'venueIds'>): AuditedRole | null {
  if (!role) return null;
  const [inCities, inVenues] = [role.cityIds.map((id) => cityIds.has(id)), role.venueIds.map((id) => venueIds.has(id))];
  const keep = (names: readonly string[], isOwn: readonly boolean[]) => names.filter((_name, index) => isOwn[index]);
  return {
    ...role,
    cityIds: keep(role.cityIds, inCities),
    cityNames: keep(role.cityNames, inCities),
    venueIds: keep(role.venueIds, inVenues),
    venueNames: keep(role.venueNames, inVenues),
  };
}

interface ReviewedLine {
  readonly stockItemId: string;
  readonly warehouseId?: string;
}

/** An entry that is seen may still name foreign places: a review of several warehouses, a role that works elsewhere too. */
export function leaveOutForeign<One extends Entry>(entry: One, own: OwnPlaces): One {
  const { content: about } = entry;
  // If it is not known in which of two warehouses an item was, nothing is said about it.
  const isOwn = (reviewId: string) => (line: ReviewedLine) => (line.warehouseId === undefined ? !own.foreignItems.has(keyOf({ reviewId, ...line })) : own.warehouseIds.has(line.warehouseId));
  if ('shortageReviewId' in about) return { ...entry, content: { ...about, lines: about.lines.filter(isOwn(about.shortageReviewId)) } };
  if ('priceRiseReviewId' in about) return { ...entry, content: { ...about, lines: about.lines.filter(isOwn(about.priceRiseReviewId)) } };
  if ('earlier' in about) return { ...entry, content: { ...about, earlier: withOwnPlacesOnly(about.earlier, own), now: withOwnPlacesOnly(about.now, own) } };
  return entry;
}

/** The entries without anything foreign in them. */
export async function showOwnOnly<One extends Entry>(api: NodePgDatabase, entries: readonly One[], { scope }: Pick<View, 'scope'>): Promise<readonly One[]> {
  const mayNameForeign = ({ content: about }: Entry) => 'shortageReviewId' in about || 'priceRiseReviewId' in about || 'earlier' in about;
  if (scope === 'group' || !entries.some(mayNameForeign)) return entries;
  const own = await readOwnPlaces(api, scope, entries);
  return entries.map((entry) => leaveOutForeign(entry, own));
}
