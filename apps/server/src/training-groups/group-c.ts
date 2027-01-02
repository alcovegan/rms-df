import type { TrainingGroup } from './group-content.ts';
import { goodsOf, OPENED_ON } from './shared-goods.ts';

const FOREST_CITY = 'Лесногорье';
const RIVER_CITY = 'Верхний Яр';
const LAKE_CITY = 'Новоозёрск';

const COMPANY = '019b7000-0000-7000-8000-000000010101';
/** Has the bar of one venue, where a company owns the kitchen: docs/adr/0002. */
const ENTREPRENEUR = '019b7000-0000-7000-8000-000000010102';
const CANTEEN_BRAND = '019b7000-0000-7000-8000-000000010201';
const COFFEE_BRAND = '019b7000-0000-7000-8000-000000010202';
const PIE_BRAND = '019b7000-0000-7000-8000-000000010203';
const OWNER = '019b7000-0000-7000-8000-000000010501';
const GLEB = '019b7000-0000-7000-8000-000000010502';
const DARIA = '019b7000-0000-7000-8000-000000010503';
const YEGOR = '019b7000-0000-7000-8000-000000010504';
const ZOYA = '019b7000-0000-7000-8000-000000010505';
const IGOR = '019b7000-0000-7000-8000-000000010506';
/** Two roles: runs one venue and buys for the whole city. */
const NINA = '019b7000-0000-7000-8000-000000010507';
const FIRST_VENUE = '019b7000-0000-7000-8000-000000010301';
const RIVER_VENUE = '019b7000-0000-7000-8000-000000010305';
const VENUE_WITH_BAR = '019b7000-0000-7000-8000-000000010302';
const FIRST_WAREHOUSE = '019b7000-0000-7000-8000-000000010401';
const KITCHEN_BESIDE_BAR = '019b7000-0000-7000-8000-000000010402';

const goods = goodsOf({ ownerId: OWNER, brandId: CANTEEN_BRAND, warehouseId: FIRST_WAREHOUSE, pointOfSaleName: 'Касса на Вокзальной' });

/** The network in three cities. The ids never change: scenarios and the training till rely on them. */
export const groupC: TrainingGroup = {
  cities: [
    { id: '019b7000-0000-7000-8000-000000010001', name: FOREST_CITY },
    { id: '019b7000-0000-7000-8000-000000010002', name: RIVER_CITY },
    { id: '019b7000-0000-7000-8000-000000010003', name: LAKE_CITY },
  ],
  legalEntities: [
    { id: COMPANY, name: 'ООО «Три самовара»' },
    { id: ENTREPRENEUR, name: 'ИП Рябинин' },
  ],
  brands: [
    { id: CANTEEN_BRAND, name: 'Самовар' },
    { id: COFFEE_BRAND, name: 'Кофе у окна' },
    { id: PIE_BRAND, name: 'Пироги и точка' },
  ],
  venues: [
    { id: FIRST_VENUE, name: 'Самовар на Вокзальной', city: FOREST_CITY, address: 'ул. Вокзальная, 3' },
    { id: VENUE_WITH_BAR, name: 'Самовар на Набережной', city: FOREST_CITY, address: 'Набережная, 12' },
    { id: '019b7000-0000-7000-8000-000000010303', name: 'Кофе у окна на Лесной', city: FOREST_CITY, address: 'ул. Лесная, 8' },
    { id: '019b7000-0000-7000-8000-000000010304', name: 'Пироги на Рыночной', city: FOREST_CITY, address: 'пл. Рыночная, 1' },
    { id: RIVER_VENUE, name: 'Самовар на Заречной', city: RIVER_CITY, address: 'ул. Заречная, 21' },
    { id: '019b7000-0000-7000-8000-000000010306', name: 'Кофе у окна на Озёрной', city: LAKE_CITY, address: 'ул. Озёрная, 5' },
  ],
  venueBrands: [
    { venueId: FIRST_VENUE, brandId: CANTEEN_BRAND, startsOn: OPENED_ON },
    { venueId: VENUE_WITH_BAR, brandId: CANTEEN_BRAND, startsOn: OPENED_ON },
    { venueId: VENUE_WITH_BAR, brandId: PIE_BRAND, startsOn: OPENED_ON },
    { venueId: '019b7000-0000-7000-8000-000000010303', brandId: COFFEE_BRAND, startsOn: OPENED_ON },
    { venueId: '019b7000-0000-7000-8000-000000010304', brandId: PIE_BRAND, startsOn: OPENED_ON },
    { venueId: RIVER_VENUE, brandId: CANTEEN_BRAND, startsOn: OPENED_ON },
    { venueId: '019b7000-0000-7000-8000-000000010306', brandId: COFFEE_BRAND, startsOn: OPENED_ON },
  ],
  warehouses: [
    { id: FIRST_WAREHOUSE, name: 'Склад на Вокзальной', venueId: FIRST_VENUE, legalEntityId: COMPANY },
    { id: KITCHEN_BESIDE_BAR, name: 'Кухня на Набережной', venueId: VENUE_WITH_BAR, legalEntityId: COMPANY },
    { id: '019b7000-0000-7000-8000-000000010403', name: 'Бар на Набережной', venueId: VENUE_WITH_BAR, legalEntityId: ENTREPRENEUR },
    { id: '019b7000-0000-7000-8000-000000010404', name: 'Склад на Лесной', venueId: '019b7000-0000-7000-8000-000000010303', legalEntityId: COMPANY },
    { id: '019b7000-0000-7000-8000-000000010405', name: 'Склад на Рыночной', venueId: '019b7000-0000-7000-8000-000000010304', legalEntityId: COMPANY },
    { id: '019b7000-0000-7000-8000-000000010406', name: 'Склад на Заречной', venueId: RIVER_VENUE, legalEntityId: COMPANY },
    { id: '019b7000-0000-7000-8000-000000010407', name: 'Склад на Озёрной', venueId: '019b7000-0000-7000-8000-000000010306', legalEntityId: COMPANY },
  ],
  users: [
    { id: OWNER, name: 'Вера Самойлова', position: 'владелец' },
    { id: GLEB, name: 'Глеб Воронцов', position: `управляющий, ${FOREST_CITY}` },
    { id: DARIA, name: 'Дарья Климова', position: `управляющий, ${RIVER_CITY}` },
    { id: YEGOR, name: 'Егор Белов', position: 'помощник управляющего' },
    { id: ZOYA, name: 'Зоя Орлова', position: 'менеджер по закупкам' },
    { id: IGOR, name: 'Игорь Лапин', position: 'закупщик' },
    { id: NINA, name: 'Нина Ершова', position: 'управляющий и закупщик' },
  ],
  access: [
    { userId: OWNER, phone: '+70000000201', isOwner: true },
    { userId: GLEB, phone: '+70000000202' },
    { userId: DARIA, phone: '+70000000203' },
    { userId: YEGOR, phone: '+70000000204' },
    { userId: ZOYA, phone: '+70000000205' },
    { userId: IGOR, phone: '+70000000206' },
    { userId: NINA, phone: '+70000000207' },
  ],
  roles: [
    { userId: GLEB, role: 'manager', cities: [FOREST_CITY] },
    { userId: DARIA, role: 'manager', venueIds: [RIVER_VENUE] },
    { userId: YEGOR, role: 'assistant_manager', venueIds: [FIRST_VENUE] },
    { userId: ZOYA, role: 'purchasing_manager', cities: [FOREST_CITY] },
    { userId: IGOR, role: 'buyer', cities: [FOREST_CITY] },
    { userId: NINA, role: 'manager', venueIds: [FIRST_VENUE] },
    { userId: NINA, role: 'buyer', cities: [FOREST_CITY] },
  ],
  ...goods,
  // Every venue sells, so that there is a city to compare another one with. A venue with a bar sells from its kitchen: the dishes are
  // made there.
  pointsOfSale: [
    ...(goods.pointsOfSale ?? []),
    { id: '019b7000-0000-7000-8000-000000010602', name: 'Касса на Набережной', warehouseId: KITCHEN_BESIDE_BAR },
    { id: '019b7000-0000-7000-8000-000000010603', name: 'Касса на Лесной', warehouseId: '019b7000-0000-7000-8000-000000010404' },
    { id: '019b7000-0000-7000-8000-000000010604', name: 'Касса на Рыночной', warehouseId: '019b7000-0000-7000-8000-000000010405' },
    { id: '019b7000-0000-7000-8000-000000010605', name: 'Касса на Заречной', warehouseId: '019b7000-0000-7000-8000-000000010406' },
    { id: '019b7000-0000-7000-8000-000000010606', name: 'Касса на Озёрной', warehouseId: '019b7000-0000-7000-8000-000000010407' },
  ],
};
