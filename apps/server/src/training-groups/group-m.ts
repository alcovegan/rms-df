import type { TrainingGroup } from './training-group.ts';

const OPENED_ON = '2026-01-01';
const CITY = 'Приозёрск';
/** The first two venues are two kitchens under one roof. */
const SHARED_ADDRESS = 'ул. Речная, 1';

const UMBRELLA_BRAND = '019b7000-0000-7000-8000-000000000201';
const LEGAL_ENTITY = '019b7000-0000-7000-8000-000000000101';

/** The small group from section 2 of the product description. The ids never change: scenarios may rely on them. */
export const groupM: TrainingGroup = {
  legalEntities: [{ id: LEGAL_ENTITY, name: 'ООО «Лукошко»' }],
  brands: [
    { id: UMBRELLA_BRAND, name: 'Лукошко' },
    { id: '019b7000-0000-7000-8000-000000000202', name: 'Лукошко Пицца', umbrellaBrandId: UMBRELLA_BRAND },
    { id: '019b7000-0000-7000-8000-000000000203', name: 'Лукошко Суши', umbrellaBrandId: UMBRELLA_BRAND },
    { id: '019b7000-0000-7000-8000-000000000204', name: 'Лукошко Кофе', umbrellaBrandId: UMBRELLA_BRAND },
  ],
  venues: [
    { id: '019b7000-0000-7000-8000-000000000301', name: 'Пицца на Речной', city: CITY, address: SHARED_ADDRESS },
    { id: '019b7000-0000-7000-8000-000000000302', name: 'Суши на Речной', city: CITY, address: SHARED_ADDRESS },
    { id: '019b7000-0000-7000-8000-000000000303', name: 'Кофейня на Садовой', city: CITY, address: 'ул. Садовая, 5' },
  ],
  venueBrands: [
    {
      venueId: '019b7000-0000-7000-8000-000000000301',
      brandId: '019b7000-0000-7000-8000-000000000202',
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
      id: '019b7000-0000-7000-8000-000000000401',
      name: 'Склад пиццы на Речной',
      venueId: '019b7000-0000-7000-8000-000000000301',
    },
    {
      id: '019b7000-0000-7000-8000-000000000402',
      name: 'Склад суши на Речной',
      venueId: '019b7000-0000-7000-8000-000000000302',
    },
    {
      id: '019b7000-0000-7000-8000-000000000403',
      name: 'Склад кофейни на Садовой',
      venueId: '019b7000-0000-7000-8000-000000000303',
    },
  ],
  warehouseLegalEntities: [
    { warehouseId: '019b7000-0000-7000-8000-000000000401', legalEntityId: LEGAL_ENTITY, startsOn: OPENED_ON },
    { warehouseId: '019b7000-0000-7000-8000-000000000402', legalEntityId: LEGAL_ENTITY, startsOn: OPENED_ON },
    { warehouseId: '019b7000-0000-7000-8000-000000000403', legalEntityId: LEGAL_ENTITY, startsOn: OPENED_ON },
  ],
};
