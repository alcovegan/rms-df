/**
 * Script: fill the running database with a training group, "pnpm group:create M".
 *
 * Created: 2026-12-24
 * Last updated: 2026-12-30
 * Status: active
 *
 * Purpose: gives scenarios and people the same data to work with: venues, brands, a legal entity, warehouses, people,
 *   goods, preparations, dishes with their prices and recipes, the till that sells them, and suppliers with agreed prices.
 * Why this exists: decisions are checked on three training groups, section 2 of the product description. M is ready.
 * When to use: on a clean system started by "pnpm dev", and once more when a newer version of RMS has added something to
 *   the group.
 * When not to use: on a database with real data. The command refuses it anyway.
 * Inputs: the name of the group; DATABASE_HOST, DATABASE_PORT and DATABASE_OWNER_PASSWORD from the environment or .env.
 *   `--if-missing`: a database that already has a group, this one or another, is no error. Staging says so before every
 *   start of a version.
 * Outputs: one line; exit code 0 if the group is there, otherwise 1.
 * Side effects: writes rows to the schema `rms`, all of them or none.
 * Safety: changes nothing if the database has a venue, a brand or any other part of a group. Shifts of the till do not count.
 *   The only exception is this very group from an earlier version: people, stock items, dishes, recipes, suppliers and
 *   agreed prices that it lacks are added, also if documents have been recorded already.
 * Idempotency: the content is always the same, ids and dates too. A second run of a whole group is refused, see Safety.
 *
 * Usage:
 *   pnpm group:create M
 *   node scripts/create-group.ts M --if-missing
 *
 * Related: apps/server/src/training-groups, deploy/staging/compose.yaml, scripts/README.md
 */
import { parseArgs } from 'node:util';

import type { MissingPart, TrainingGroup } from '../apps/server/src/training-groups/group-content.ts';
import { groupM } from '../apps/server/src/training-groups/group-m.ts';
import { fillWithTrainingGroup, type FillResult } from '../apps/server/src/training-groups/training-group.ts';
import { messageOf } from './messages.ts';
import { loadEnvironmentFile, readDevSettings } from './settings.ts';

const GROUPS = new Map<string, TrainingGroup>([
  // Latin and Cyrillic letters look the same here, so both are accepted.
  ['M', groupM],
  ['М', groupM],
]);

const PROBLEMS: Readonly<Record<Exclude<FillResult['state'], 'filled' | 'completed'>, string>> = {
  'not-migrated': 'в базе ещё нет таблиц. Выполните pnpm db:migrate и повторите.',
  'not-empty': 'в базе уже есть группа, ничего не изменено. Учебную группу создают только там, где группы ещё нет.',
};

function describe({ users, stockItems, recipes = [], dishes = [], dishRecipes = [], pointsOfSale = [], suppliers = [], agreedPrices = [] }: MissingPart): string {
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
  ].join(', ');
}

async function createGroup(name: string | undefined, isExistingFine: boolean): Promise<void> {
  const group = GROUPS.get(name ?? '');
  if (!group) throw new Error('укажите учебную группу: pnpm group:create M. Другие группы пока не готовы.');
  loadEnvironmentFile();
  const result = await fillWithTrainingGroup(readDevSettings(process.env).databaseUrl, group);
  switch (result.state) {
    case 'filled':
      console.log(
        `Учебная группа М создана: 3 заведения, 3 бренда под одним зонтичным, 1 юрлицо, 3 склада, ${describe(group)}.`,
      );
      return;
    case 'completed':
      console.log(
        `Учебная группа М уже была. Добавлено то, чего в ней не хватало: ${describe(result.added)}.`,
      );
      return;
    case 'not-empty':
      if (!isExistingFine) throw new Error(PROBLEMS[result.state]);
      console.log('Группа уже есть, ничего не изменено.');
      return;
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
