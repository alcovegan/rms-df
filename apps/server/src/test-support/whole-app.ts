import { type App, buildApp, type PeopleOptions, type StockOptions } from '../app.ts';
import { NOT_ASKED_YET } from '../till/exchange.ts';
import type { SignedInUser } from '../users/identify-user.ts';
import { createPeople } from '../users/test-support/signed-in.ts';

/** What a question that gets through is answered with: 503. Nothing else in these tests is. */
function getsThrough(): Promise<never> {
  return Promise.reject(new Error('There is no database here'));
}

const STOCK: StockOptions = {
  readUsers: getsThrough,
  recordDocument: getsThrough,
  reader: { readWarehouses: getsThrough, readStockItems: getsThrough, readStock: getsThrough, readAuditLog: getsThrough },
  kitchen: { readPreparations: getsThrough, recordRecipe: getsThrough, recordCooking: getsThrough, correctPrices: getsThrough, readDocument: getsThrough },
  purchases: { readSuppliers: getsThrough, readOrders: getsThrough, readOrder: getsThrough, readOffAgreementReceipts: getsThrough, recordAgreedPrice: getsThrough, recordOrder: getsThrough },
  counts: { readCountSheet: getsThrough, readCountedItems: getsThrough, readCount: getsThrough, recordCount: getsThrough },
  morning: { readMorning: getsThrough, readVenueDay: getsThrough, readDishSales: getsThrough, recordTarget: getsThrough, readExchangeReport: () => NOT_ASKED_YET },
  shortages: { readShortages: getsThrough, recordReview: getsThrough },
  toDealWith: { readToDealWith: getsThrough, recordRiseReview: getsThrough },
  structure: { readStructure: getsThrough, addToStructure: getsThrough, correctStructure: getsThrough },
};

/** The server with every address that it has, and without a database. */
export function buildWholeApp(sessions: ReadonlyMap<string, SignedInUser>, { people, stock, ...others }: { readonly people?: Partial<PeopleOptions>; readonly stock?: Partial<StockOptions> } & Pick<Parameters<typeof buildApp>[0], 'shifts' | 'shift' | 'menu'> = {}): Promise<App> {
  return buildApp({
    readDatabaseTime: getsThrough,
    people: createPeople(sessions, people),
    shifts: { readShifts: getsThrough, readExchangeReport: () => NOT_ASKED_YET },
    shift: { readShift: getsThrough },
    menu: { readDishes: getsThrough },
    stock: { ...STOCK, ...stock },
    ...others,
  });
}
