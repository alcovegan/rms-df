import type { TrainingGroup } from './group-content.ts';

/** Every training group has always been there. */
export const OPENED_ON = '2026-01-01';

const CHICKEN = '019b7000-0000-7000-8000-000000000601';
const EGG = '019b7000-0000-7000-8000-000000000603';
const OLIVE_OIL = '019b7000-0000-7000-8000-000000000604';
const MUSTARD = '019b7000-0000-7000-8000-000000000605';
const PARMESAN = '019b7000-0000-7000-8000-000000000606';
const GARLIC = '019b7000-0000-7000-8000-000000000607';
const LEMON_JUICE = '019b7000-0000-7000-8000-000000000608';
const SAUCE = '019b7000-0000-7000-8000-000000000651';
const GARLIC_OIL = '019b7000-0000-7000-8000-000000000652';
const FARM = '019b7000-0000-7000-8000-000000000901';
const WHOLESALE = '019b7000-0000-7000-8000-000000000902';
const CAESAR = '019b7000-0000-7000-8000-000000000701';
const CARBONARA = '019b7000-0000-7000-8000-000000000702';

export interface PlaceOfGoods {
  /** Who has written the recipes and agreed the prices. */
  readonly ownerId: string;
  /** Has the dishes on its menu. */
  readonly brandId: string;
  /** The training till sells from it. */
  readonly warehouseId: string;
  readonly pointOfSaleName: string;
}

type Goods = Omit<TrainingGroup, 'cities' | 'legalEntities' | 'brands' | 'venues' | 'venueBrands' | 'warehouses' | 'users' | 'access' | 'roles'>;

/** Goods, preparations, dishes, recipes, suppliers and prices: every training group has the same ones. */
export function goodsOf({ ownerId, brandId, warehouseId, pointOfSaleName }: PlaceOfGoods): Goods {
  /** Recipes and agreed prices have always been there: every database says the same about them, also when they were recorded. */
  const recordedFacts = { validFrom: OPENED_ON, recordedAt: new Date(`${OPENED_ON}T00:00:00Z`), authorId: ownerId };
  return {
    stockItems: [
      { id: CHICKEN, name: 'Куриное филе', unit: 'kg' },
      { id: '019b7000-0000-7000-8000-000000000602', name: 'Сливки 33%', unit: 'l' },
      { id: EGG, name: 'Яйцо', unit: 'piece' },
      { id: OLIVE_OIL, name: 'Масло оливковое', unit: 'l' },
      { id: MUSTARD, name: 'Горчица дижонская', unit: 'kg' },
      { id: PARMESAN, name: 'Сыр пармезан', unit: 'kg' },
      { id: GARLIC, name: 'Чеснок', unit: 'kg' },
      { id: LEMON_JUICE, name: 'Сок лимонный', unit: 'l' },
      { id: SAUCE, name: 'Соус «Цезарь»', unit: 'kg', kind: 'preparation' },
      { id: GARLIC_OIL, name: 'Чесночное масло', unit: 'l', kind: 'preparation' },
      // Without a recipe: somebody still has to write it.
      { id: '019b7000-0000-7000-8000-000000000653', name: 'Заправка для салата', unit: 'kg', kind: 'preparation' },
    ],
    recipes: [
      {
        ...recordedFacts,
        id: '019b7000-0000-7000-8000-000000000801',
        preparationId: SAUCE,
        output: '2',
        // Scenario S2: at the usual prices exactly 600 roubles.
        ingredients: [
          { stockItemId: OLIVE_OIL, quantity: '1.2' },
          { stockItemId: EGG, quantity: '10' },
          { stockItemId: PARMESAN, quantity: '0.1' },
          { stockItemId: MUSTARD, quantity: '0.1' },
          { stockItemId: LEMON_JUICE, quantity: '0.2' },
        ],
      },
      {
        ...recordedFacts,
        id: '019b7000-0000-7000-8000-000000000802',
        preparationId: GARLIC_OIL,
        output: '1',
        ingredients: [
          { stockItemId: OLIVE_OIL, quantity: '1' },
          { stockItemId: GARLIC, quantity: '0.15' },
        ],
      },
    ],
    dishes: [
      { id: CAESAR, name: 'Салат «Цезарь»', brandId },
      // Without a recipe: somebody still has to write it.
      { id: CARBONARA, name: 'Паста карбонара', brandId },
    ],
    dishPrices: [
      { dishId: CAESAR, validFrom: OPENED_ON, price: '450' },
      { dishId: CARBONARA, validFrom: OPENED_ON, price: '520' },
    ],
    dishRecipes: [
      {
        ...recordedFacts,
        id: '019b7000-0000-7000-8000-000000000811',
        dishId: CAESAR,
        output: '1',
        // Scenario S3: at the prices of S1 and S2 ten portions cost 619.66 roubles.
        ingredients: [
          { stockItemId: CHICKEN, quantity: '0.15' },
          { stockItemId: SAUCE, quantity: '0.03' },
        ],
      },
    ],
    // The one that the training till names, `apps/training-till/src/cash-shift-list.ts`.
    pointsOfSale: [{ id: '1b17ee6b-c499-4916-9347-fe854d3067b4', name: pointOfSaleName, warehouseId }],
    // The other dishes of the training till stay unknown on purpose: that happens in every restaurant.
    dishMatches: [
      { tillDishCode: '00012', dishId: CAESAR },
      { tillDishCode: '00027', dishId: CARBONARA },
    ],
    suppliers: [
      { id: FARM, name: 'Ферма „Приозёрская“' },
      { id: WHOLESALE, name: 'Продукты оптом' },
    ],
    // The prices of the scenarios S1 and S2. Cream and garlic have none: somebody still has to agree on them.
    agreedPrices: [
      { ...recordedFacts, id: '019b7000-0000-7000-8000-000000000911', supplierId: FARM, stockItemId: CHICKEN, price: '350' },
      { ...recordedFacts, id: '019b7000-0000-7000-8000-000000000912', supplierId: FARM, stockItemId: EGG, price: '12' },
      { ...recordedFacts, id: '019b7000-0000-7000-8000-000000000913', supplierId: WHOLESALE, stockItemId: OLIVE_OIL, price: '250' },
      { ...recordedFacts, id: '019b7000-0000-7000-8000-000000000914', supplierId: WHOLESALE, stockItemId: PARMESAN, price: '1000' },
      { ...recordedFacts, id: '019b7000-0000-7000-8000-000000000915', supplierId: WHOLESALE, stockItemId: MUSTARD, price: '300' },
      { ...recordedFacts, id: '019b7000-0000-7000-8000-000000000916', supplierId: WHOLESALE, stockItemId: LEMON_JUICE, price: '250' },
    ],
  };
}
