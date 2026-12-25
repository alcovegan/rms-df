import type { OffAgreementReceipt, ShownOrder, ShownOrderLine } from './purchases-api.js';

/**
 * Answers of the server that are put together by the scenario: long names, large numbers and every difference at once.
 * The same ones are used for the states of the pages and for wide windows.
 */
const id = (number: number) => `01990000-0000-7000-8000-0000000006${number}`;

const TODAY = '2026-12-25';
export const WAREHOUSE_NAME = 'Склад пиццы на Речной';
export const LONG_SUPPLIER = 'Фермерское хозяйство «Приозёрская птица и овощи», отдел оптовых поставок';
export const SMALL_SUPPLIER = 'Пекарня';
export const SILENT_SUPPLIER = 'Рыбная лавка';
export const LONG_ITEM = 'Филе куриное охлаждённое без кожи, подложка, фермерское хозяйство «Приозёрское»';
export const LONG_USER = 'Константин Константинопольский';

const WAREHOUSE = { id: '019b7000-0000-7000-8000-000000000401', name: WAREHOUSE_NAME };
const SUPPLIER = { id: id(11), name: LONG_SUPPLIER };
const BAKERY = { id: id(12), name: SMALL_SUPPLIER };
const MEAT = { stockItemId: id(21), name: LONG_ITEM, unit: 'kg' };
const EGG = { stockItemId: id(22), name: 'Яйцо', unit: 'piece' };
const OIL = { stockItemId: id(23), name: 'Масло оливковое', unit: 'l' };
const FLOUR = { stockItemId: id(24), name: 'Мука', unit: 'kg' };

export const LISTS = {
  '/api/users': { users: [{ id: id(61), name: 'Анна Волкова', position: 'управляющий' }] },
  '/api/warehouses': { warehouses: [{ ...WAREHOUSE, venueName: 'Пицца на Речной' }] },
  '/api/stock-items': { stockItems: [MEAT, EGG, OIL, FLOUR].map(({ stockItemId, ...item }) => ({ id: stockItemId, ...item, kind: 'goods' })) },
  '/api/warehouses/*': { items: [{ ...MEAT, kind: 'goods', quantity: '14.5', cost: '5120', averagePrice: '353.10' }] },
};

const price = (number: number, item: typeof MEAT, amount: string, validFrom = '2026-01-01', validTo: string | null = null) => ({ id: id(number), ...item, price: amount, validFrom, validTo });
export const SUPPLIERS_REPORT = {
  today: TODAY,
  suppliers: [
    { ...BAKERY, prices: [price(31, FLOUR, '45.5')] },
    { id: id(13), name: SILENT_SUPPLIER, prices: [] },
    { ...SUPPLIER, prices: [price(32, OIL, '250'), price(33, MEAT, '9999999.98', '2026-02-01', '2027-01-31'), price(34, MEAT, '360', '2027-02-01'), price(35, EGG, '12')] },
  ],
};

const waits = (item: typeof MEAT, quantity: string, agreedPrice: string): ShownOrderLine => ({ ...item, quantity, agreedPrice, received: '0', quantityDifference: null, prices: [], overpaid: null });
const order = (number: number, changes: Partial<ShownOrder>): ShownOrder => ({
  id: id(number),
  at: '2026-12-24T09:15:00.000Z',
  userName: LONG_USER,
  supplier: SUPPLIER,
  warehouse: WAREHOUSE,
  state: 'waiting',
  lines: [],
  notOrdered: [],
  overpaid: null,
  receipts: [],
  ...changes,
});
const receipt = (number: number, happenedAt = '2026-12-25T07:42:00.000Z') => ({ documentId: id(number), happenedAt, userName: LONG_USER });

export const WAITING_ORDER = order(41, { lines: [waits(MEAT, '999999.999', '9999999.98'), waits(EGG, '30', '12'), waits(OIL, '2', '250')] });
/** Less and dearer, two prices, nothing, more and cheaper, and something that nobody has ordered. */
export const DIFFERENT_ORDER = order(42, {
  state: 'received',
  lines: [
    { ...MEAT, quantity: '10', agreedPrice: '350', received: '9.5', quantityDifference: '-0.5', prices: [{ price: '360', quantity: '9.5', priceDifference: '10' }], overpaid: '95' },
    {
      ...EGG,
      quantity: '1000',
      agreedPrice: '12',
      received: '1200',
      quantityDifference: '200',
      prices: [{ price: '11.5', quantity: '1000', priceDifference: '-0.5' }, { price: '14', quantity: '200', priceDifference: '2' }],
      overpaid: '-100',
    },
    { ...OIL, quantity: '2', agreedPrice: '250', received: '0', quantityDifference: '-2', prices: [], overpaid: '0' },
  ],
  notOrdered: [{ ...FLOUR, received: '25', prices: [{ price: '45.5', quantity: '25' }] }],
  overpaid: '-5',
  receipts: [receipt(51, '2026-12-24T15:42:00.000Z'), receipt(52)],
});
export const AGREED_ORDER = order(43, {
  supplier: BAKERY,
  state: 'received',
  lines: [{ ...FLOUR, quantity: '50', agreedPrice: '45.5', received: '50', quantityDifference: '0', prices: [{ price: '45.5', quantity: '50', priceDifference: '0' }], overpaid: '0' }],
  overpaid: '0',
  receipts: [receipt(53)],
});
export const OFF_RECEIPT: OffAgreementReceipt = {
  ...receipt(54),
  warehouseName: WAREHOUSE_NAME,
  lines: [{ name: LONG_ITEM, unit: 'kg', quantity: '2.125', price: '400' }, { name: 'Томаты', unit: 'kg', quantity: '2', price: '250.5' }],
};

const entry = (number: number, action: string, more: object) => ({ id: id(number), at: `2026-12-24T09:${number}:00.000Z`, userName: 'Анна Волкова', action, ...more });
const received = { warehouseName: WAREHOUSE_NAME, happenedAt: '2026-12-24T09:40:00.000Z', lines: [{ name: LONG_ITEM, unit: 'kg', quantity: '9.5', price: '360' }] };
/** One entry of every new kind. The last receipt is from before anybody was asked about an order. */
export const JOURNAL = {
  hasOlder: false,
  entries: [
    entry(59, 'goods_receipt_recorded', { ...received, documentId: id(54), purchase: null }),
    entry(58, 'goods_receipt_recorded', { ...received, documentId: id(51), purchase: { supplierName: LONG_SUPPLIER }, lines: [{ ...received.lines[0], quantity: '7.5' }] }),
    entry(57, 'purchase_order_recorded', { supplier: { name: LONG_SUPPLIER }, warehouseName: WAREHOUSE_NAME, lines: [{ name: LONG_ITEM, unit: 'kg', quantity: '10', price: '350.5' }, { name: 'Яйцо', unit: 'piece', quantity: '30', price: '12' }] }),
    entry(56, 'agreed_price_recorded', { supplier: { name: LONG_SUPPLIER }, item: { name: LONG_ITEM, unit: 'kg' }, price: '351.5', validFrom: '2026-02-01', validTo: '2026-11-30', lines: [] }),
    entry(55, 'agreed_price_recorded', { supplier: { name: SMALL_SUPPLIER }, item: { name: 'Мука', unit: 'kg' }, price: '45.5', validFrom: '2026-03-01', validTo: null, lines: [] }),
    entry(54, 'goods_receipt_recorded', { ...received, documentId: id(55), lines: [{ name: 'Мука', unit: 'kg', quantity: '25', price: '45' }] }),
  ],
};

/** Every address of this ticket answers something. */
export const FULL = {
  ...LISTS,
  '/api/clock': { now: '2026-12-25T09:00:00.000Z' },
  '/api/suppliers': SUPPLIERS_REPORT,
  '/api/purchase-orders': { orders: [WAITING_ORDER, DIFFERENT_ORDER, AGREED_ORDER] },
  [`/api/purchase-orders/${WAITING_ORDER.id}`]: WAITING_ORDER,
  [`/api/purchase-orders/${DIFFERENT_ORDER.id}`]: DIFFERENT_ORDER,
  [`/api/purchase-orders/${AGREED_ORDER.id}`]: AGREED_ORDER,
  '/api/off-agreement-receipts': { receipts: [OFF_RECEIPT] },
  '/api/audit-log': JOURNAL,
};
export const NOTHING_ORDERED = { ...FULL, '/api/purchase-orders': { orders: [] }, '/api/off-agreement-receipts': { receipts: [] } };
/** A group M from before this ticket. */
export const WITHOUT_SUPPLIERS = { ...NOTHING_ORDERED, '/api/suppliers': { today: TODAY, suppliers: [] } };
export const WITHOUT_GROUP = {
  ...WITHOUT_SUPPLIERS,
  '/api/users': { users: [] },
  '/api/warehouses': { warehouses: [] },
  '/api/stock-items': { stockItems: [] },
  '/api/warehouses/*': { items: [] },
  '/api/audit-log': { hasOlder: false, entries: [] },
};
