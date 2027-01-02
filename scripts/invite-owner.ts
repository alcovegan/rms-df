/**
 * Script: give an owner their first link, "pnpm owner:invite <name> <phone>".
 *
 * Created: 2027-01-01
 * Last updated: 2027-01-02
 * Status: active
 *
 * Purpose: prints a link with which the owner chooses a password. Everybody else is invited by the owner on the page «Сотрудники».
 * Why this exists: in a new system, and after the update that brought signing in, nobody can sign in yet and so nobody can invite.
 * When to use: for the first owner; for one who has forgotten the password while there is no other owner; to make one more owner.
 * When not to use: for anybody who is no owner. The people of a training group have known passwords already, see README.md.
 * Inputs: the name and the phone number, in any spelling; DATABASE_HOST, DATABASE_PORT, DATABASE_OWNER_PASSWORD, RMS_ADDRESS
 *   and WEB_PORT from the environment or .env.
 * Outputs: who it is for and the link. Exit code 0, or 1 with the reason in words.
 * Side effects: a person who is not there yet is added as «владелец». One who is there becomes an owner, gets the number
 *   and loses the role from before: an owner needs none.
 *   Earlier links of this person stop working. All of it is in the journal, apart from the link.
 * Safety: changes nothing if two people have this name or if somebody else has the number. A password that is set already works
 *   until the new one is chosen. Whoever sees the link can sign in as the owner: it works once and for three days.
 * Idempotency: safe to repeat, every run gives another link and the one before it stops working.
 *
 * Usage:
 *   pnpm owner:invite "Вера Самойлова" "+7 900 123-45-67"
 *
 * Related: apps/server/src/users/owner-invitation.ts, docs/staging.md, scripts/README.md
 */
import { parseArgs } from 'node:util';

import { inviteOwner, type OwnerInvitationResult } from '../apps/server/src/users/owner-invitation.ts';
import { messageOf } from './messages.ts';
import { loadEnvironmentFile, readDevSettings, readPageAddress } from './settings.ts';

const USAGE = 'укажите имя и номер телефона: pnpm owner:invite "Вера Самойлова" "+7 900 123-45-67".';

function describeProblem(result: Exclude<OwnerInvitationResult, { readonly state: 'invited' }>): string {
  switch (result.state) {
    case 'not-migrated':
      return 'в базе ещё нет нужных таблиц. Выполните pnpm db:migrate и повторите.';
    case 'wrong-name':
      return 'имя должно быть от 1 до 100 знаков, в одну строку.';
    case 'wrong-phone':
      return 'это не похоже на номер телефона. Напишите его, например, так: "+7 900 123-45-67". Номер другой страны — с «+» и кодом.';
    case 'several':
      return 'людей с таким именем несколько, и непонятно, кто из них владелец. Ничего не изменено. Добавьте кому-нибудь из них отчество или укажите другое имя.';
    case 'phone-taken':
      return `этот номер уже у другого человека: ${result.by}. Ничего не изменено.`;
  }
}

try {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [name, phone, ...more] = positionals;
  if (name === undefined || phone === undefined || more.length > 0) throw new Error(USAGE);
  loadEnvironmentFile();
  const address = readPageAddress(process.env);
  const result = await inviteOwner(readDevSettings(process.env).databaseUrl, { name, phone });
  if (result.state !== 'invited') throw new Error(describeProblem(result));
  console.log(`${result.isNew ? 'Добавлен новый человек' : 'Ссылка для человека'}: ${result.name}, владелец.`);
  console.log(`${address}/invite#${result.token}`);
  console.log('Ссылка действует 3 дня и только один раз. Не пересылайте её никому: по ней входят от имени владельца.');
} catch (error) {
  console.error(`Ошибка: ${messageOf(error)}`);
  process.exitCode = 1;
}
