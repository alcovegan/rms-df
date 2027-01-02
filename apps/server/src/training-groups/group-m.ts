import type { TrainingGroup } from './group-content.ts';
import { goodsOf, OPENED_ON } from './shared-goods.ts';

const CITY = 'Приозёрск';
/** The first two venues are two kitchens under one roof. */
const SHARED_ADDRESS = 'ул. Речная, 1';

const UMBRELLA_BRAND = '019b7000-0000-7000-8000-000000000201';
const PIZZA_BRAND = '019b7000-0000-7000-8000-000000000202';
const PIZZA_VENUE = '019b7000-0000-7000-8000-000000000301';
const PIZZA_WAREHOUSE = '019b7000-0000-7000-8000-000000000401';
const LEGAL_ENTITY = '019b7000-0000-7000-8000-000000000101';

const ANNA = '019b7000-0000-7000-8000-000000000501';
const PETR = '019b7000-0000-7000-8000-000000000502';
const OWNER = '019b7000-0000-7000-8000-000000000503';

/** The small group from section 2 of the product description. The ids never change: scenarios may rely on them. */
export const groupM: TrainingGroup = {
  cities: [{ id: '019b7000-0000-7000-8000-000000000001', name: CITY }],
  legalEntities: [{ id: LEGAL_ENTITY, name: 'ООО «Лукошко»' }],
  brands: [
    { id: UMBRELLA_BRAND, name: 'Лукошко' },
    { id: PIZZA_BRAND, name: 'Лукошко Пицца', umbrellaBrandId: UMBRELLA_BRAND },
    { id: '019b7000-0000-7000-8000-000000000203', name: 'Лукошко Суши', umbrellaBrandId: UMBRELLA_BRAND },
    { id: '019b7000-0000-7000-8000-000000000204', name: 'Лукошко Кофе', umbrellaBrandId: UMBRELLA_BRAND },
  ],
  venues: [
    { id: PIZZA_VENUE, name: 'Пицца на Речной', city: CITY, address: SHARED_ADDRESS },
    { id: '019b7000-0000-7000-8000-000000000302', name: 'Суши на Речной', city: CITY, address: SHARED_ADDRESS },
    { id: '019b7000-0000-7000-8000-000000000303', name: 'Кофейня на Садовой', city: CITY, address: 'ул. Садовая, 5' },
  ],
  venueBrands: [
    {
      venueId: PIZZA_VENUE,
      brandId: PIZZA_BRAND,
      startsOn: OPENED_ON,
    },
    {
      venueId: '019b7000-0000-7000-8000-000000000302',
      brandId: '019b7000-0000-7000-8000-000000000203',
      startsOn: OPENED_ON,
    },
    {
      venueId: '019b7000-0000-7000-8000-000000000303',
      brandId: '019b7000-0000-7000-8000-000000000204',
      startsOn: OPENED_ON,
    },
  ],
  warehouses: [
    {
      id: PIZZA_WAREHOUSE,
      name: 'Склад пиццы на Речной',
      venueId: PIZZA_VENUE,
      legalEntityId: LEGAL_ENTITY,
    },
    {
      id: '019b7000-0000-7000-8000-000000000402',
      name: 'Склад суши на Речной',
      venueId: '019b7000-0000-7000-8000-000000000302',
      legalEntityId: LEGAL_ENTITY,
    },
    {
      id: '019b7000-0000-7000-8000-000000000403',
      name: 'Склад кофейни на Садовой',
      venueId: '019b7000-0000-7000-8000-000000000303',
      legalEntityId: LEGAL_ENTITY,
    },
  ],
  users: [
    { id: ANNA, name: 'Анна Волкова', position: 'управляющий' },
    { id: PETR, name: 'Пётр Лебедев', position: 'помощник управляющего' },
    { id: OWNER, name: 'Ольга Соколова', position: 'владелец' },
  ],
  access: [
    { userId: ANNA, phone: '+70000000101' },
    { userId: PETR, phone: '+70000000102' },
    { userId: OWNER, phone: '+70000000103', isOwner: true },
  ],
  roles: [
    { userId: ANNA, role: 'manager', venueIds: [PIZZA_VENUE] },
    { userId: PETR, role: 'assistant_manager', venueIds: [PIZZA_VENUE] },
  ],
  ...goodsOf({ ownerId: OWNER, brandId: PIZZA_BRAND, warehouseId: PIZZA_WAREHOUSE, pointOfSaleName: 'Касса на Речной' }),
};
