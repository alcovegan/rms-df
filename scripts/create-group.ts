/**
 * Script: fill the running database with a training group, "pnpm group:create M" or "pnpm group:create C".
 *
 * Created: 2026-12-24
 * Last updated: 2027-01-02
 * Status: active
 *
 * Purpose: gives scenarios and people the same data to work with: cities, venues, brands, legal entities, warehouses, people
 *   with their roles, goods, preparations, dishes with their prices and recipes, the tills that sell them, and suppliers with agreed prices.
 * Why this exists: decisions are checked on three training groups, section 2 of the product description. M is a small group in one
 *   city, C a network in three. K is not ready.
 * When to use: on a clean system started by "pnpm dev", also if its first owner is there already, and once more when a newer version of RMS has added something to
 *   the group.
 * When not to use: on a database with real data. The command refuses it as soon as there is a city, a venue or goods. People alone
 *   are no group, and the training people who are added then sign in with a password that everybody knows, one of them as an owner.
 * Inputs: the name of the group; DATABASE_HOST, DATABASE_PORT and DATABASE_OWNER_PASSWORD from the environment or .env.
 *   `--if-missing`: a database that already has a group, this one or another, is no error. Staging says so before every
 *   start of a version.
 * Outputs: what was created and how to sign in; exit code 0 if the group is there, otherwise 1.
 * Side effects: writes rows to the schema `rms`, all of them or none.
 * Safety: changes nothing if the database has a venue, a brand or any other part of a group. Shifts of the till do not count, and
 *   neither do people: whoever is there stays exactly as they are, and if one of them has a number of the training group, nothing is
 *   created.
 *   The only exception is this very group from an earlier version: people, stock items, dishes, recipes, points of sale,
 *   suppliers and agreed prices that it lacks are added, also if documents have been recorded already. So are phone numbers,
 *   the training password, the owner and the roles. Whoever has a number, a password or a role already keeps it, and a role that an
 *   owner has changed or taken away on the page is not given again.
 * Idempotency: the content is always the same, ids and dates too. A second run of a whole group is refused, see Safety.
 *
 * Usage:
 *   pnpm group:create M
 *   pnpm group:create C
 *   node scripts/create-group.ts M --if-missing
 *
 * Related: apps/server/src/training-groups, deploy/staging/compose.yaml, scripts/README.md
 */
import { parseArgs } from 'node:util';

import { groupC } from '../apps/server/src/training-groups/group-c.ts';
import { type MissingPart, TRAINING_PASSWORD, type TrainingGroup } from '../apps/server/src/training-groups/group-content.ts';
import { groupM } from '../apps/server/src/training-groups/group-m.ts';
import { fillWithTrainingGroup, type FillResult } from '../apps/server/src/training-groups/training-group.ts';
import { messageOf } from './messages.ts';
import { loadEnvironmentFile, readDevSettings } from './settings.ts';

interface NamedGroup {
  /** In Cyrillic, as in the documents. */
  readonly name: string;
  readonly structure: string;
  readonly group: TrainingGroup;
}
const M: NamedGroup = { name: 'М', structure: '3 заведения, 3 бренда под одним зонтичным, 1 юрлицо, 3 склада', group: groupM };
const C: NamedGroup = { name: 'С', structure: '6 заведений в 3 городах, 3 бренда, 2 юрлица, 7 складов', group: groupC };

const GROUPS = new Map<string, NamedGroup>([
  // Latin and Cyrillic letters look the same here, so both are accepted.
  ['M', M],
  ['М', M],
  ['C', C],
  ['С', C],
]);

const PROBLEMS: Readonly<Record<Exclude<FillResult['state'], 'filled' | 'completed' | 'phone-taken'>, string>> = {
  'not-migrated': 'в базе ещё нет таблиц. Выполните pnpm db:migrate и повторите.',
  'not-empty': 'в базе уже есть группа, ничего не изменено. Учебную группу создают только там, где группы ещё нет.',
};

/** Not a secret: nobody but the people of a training group has it. */
const HOW_TO_SIGN_IN = `Пароль у всех людей группы один: ${TRAINING_PASSWORD}. Номера телефонов — в README.md, раздел «Вход».`;

function describe({ users, stockItems, recipes = [], dishes = [], dishRecipes = [], pointsOfSale = [], suppliers = [], agreedPrices = [] }: MissingPart, accessCount: number, roleCount: number): string {
  const preparations = stockItems.filter(({ kind }) => kind === 'preparation');
  return [
    `людей — ${users.length}`,
    `товаров — ${stockItems.length - preparations.length}`,
    `заготовок — ${preparations.length}`,
    `блюд — ${dishes.length}`,
    `рецептур — ${recipes.length + dishRecipes.length}`,
    `точек продаж — ${pointsOfSale.length}`,
    `поставщиков — ${suppliers.length}`,
    `договорных цен — ${agreedPrices.length}`,
    `входов — ${accessCount}`,
    `ролей — ${roleCount}`,
  ].join(', ');
}

async function createGroup(letter: string | undefined, isExistingFine: boolean): Promise<void> {
  const wanted = GROUPS.get(letter ?? '');
  if (!wanted) throw new Error('укажите учебную группу: pnpm group:create M или pnpm group:create C. Другие группы пока не готовы.');
  const { name, structure, group } = wanted;
  loadEnvironmentFile();
  const result = await fillWithTrainingGroup(readDevSettings(process.env).databaseUrl, group);
  switch (result.state) {
    case 'filled':
      console.log(
        `Учебная группа ${name} создана: ${structure}, ${describe(group, group.access?.length ?? 0, group.roles?.length ?? 0)}.`,
      );
      if (result.hadPeople) console.log('Люди, которые уже были, остались как есть.');
      console.log(HOW_TO_SIGN_IN);
      return;
    case 'completed':
      console.log(
        `Учебная группа ${name} уже была. Добавлено то, чего в ней не хватало: ${describe(result.added, result.accessCount, result.roleCount)}.`,
      );
      if (result.accessCount > 0) console.log(HOW_TO_SIGN_IN);
      return;
    case 'not-empty':
      if (!isExistingFine) throw new Error(PROBLEMS[result.state]);
      console.log('Группа уже есть, ничего не изменено.');
      return;
    case 'phone-taken':
      throw new Error(`номер ${result.phone} нужен учебной группе, а он уже у другого человека: ${result.by}. Ничего не изменено. Дайте этому человеку другой номер и повторите.`);
    case 'not-migrated':
      throw new Error(PROBLEMS[result.state]);
  }
}

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { 'if-missing': { type: 'boolean', default: false } } });
  await createGroup(positionals[0], values['if-missing']);
} catch (error) {
  console.error(`Ошибка: ${messageOf(error)}`);
  process.exitCode = 1;
}
