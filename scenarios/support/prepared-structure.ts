/** Answers of `GET /api/structure` for the pages. */
export const NORTH = { id: 'ff000000-0000-4000-8000-000000000001', name: 'Северск' };
export const SOUTH = { id: 'ff000000-0000-4000-8000-000000000002', name: 'Южнореченск-на-Дальней-Протоке' };
const UMBRELLA = { id: 'ff000000-0000-4000-8000-000000000011', name: 'Лапоть', umbrellaBrandId: null };
const MEMBER = { id: 'ff000000-0000-4000-8000-000000000012', name: 'Лапоть Блины', umbrellaBrandId: UMBRELLA.id };
export const FIRST_ENTITY = { id: 'ff000000-0000-4000-8000-000000000021', name: 'ООО «Лапоть»' };
export const SECOND_ENTITY = { id: 'ff000000-0000-4000-8000-000000000022', name: 'ИП Берестов' };
export const VENUE = { id: 'ff000000-0000-4000-8000-000000000031', name: 'Блинная «Очень длинное название у старой пристани»', cityId: NORTH.id, address: 'набережная Адмирала Крузенштерна, дом 128, корпус 4, строение 2', brandIds: [MEMBER.id] };
const KITCHEN = { id: 'ff000000-0000-4000-8000-000000000041', name: 'Кухня блинной', venueId: VENUE.id, legalEntityId: FIRST_ENTITY.id };
const BAR = { id: 'ff000000-0000-4000-8000-000000000042', name: 'Бар блинной', venueId: VENUE.id, legalEntityId: SECOND_ENTITY.id };
export const COMMON = { id: 'ff000000-0000-4000-8000-000000000043', name: 'Распределительный', venueId: null, legalEntityId: FIRST_ENTITY.id };

/** Two cities, one of them without a venue, two legal entities, a warehouse of the whole group. */
export const FULL_STRUCTURE = { cities: [NORTH, SOUTH], brands: [UMBRELLA, MEMBER], legalEntities: [SECOND_ENTITY, FIRST_ENTITY], venues: [VENUE], warehouses: [BAR, KITCHEN, COMMON] };
export const ONE_ENTITY = { ...FULL_STRUCTURE, legalEntities: [FIRST_ENTITY], warehouses: [KITCHEN] };
export const EMPTY_STRUCTURE = { cities: [], brands: [], legalEntities: [], venues: [], warehouses: [] };
