import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import * as tables from '../database/schema.ts';
import { waitForPeople } from '../database/turns.ts';
import { hashPassword } from '../users/password-hash.ts';
import { TRAINING_PASSWORD, type TrainingAccess, type TrainingGroup } from './group-content.ts';

export interface StoredAccess {
  readonly userId: string;
  readonly phone: string | null;
  readonly isOwner: boolean;
  readonly hasPassword: boolean;
}

/** What somebody of the group does not have yet. */
export interface MissingAccess {
  readonly userId: string;
  readonly phone?: string;
  readonly isOwner?: true;
  readonly needsPassword: boolean;
}

/**
 * Only what is not there: whoever has got another number or has chosen a password of their own keeps it. `stored`: everybody
 * in the database. A number that somebody else has already is left to them.
 */
export function findMissingAccess(stored: readonly StoredAccess[], access: readonly TrainingAccess[]): MissingAccess[] {
  return access.flatMap(({ userId, phone, isOwner = false }) => {
    const now = stored.find((one) => one.userId === userId);
    const needsPhone = (now?.phone ?? null) === null && !stored.some((one) => one.phone === phone);
    const needsOwner = isOwner && !now?.isOwner;
    const needsPassword = !now?.hasPassword;
    return needsPhone || needsOwner || needsPassword ? [{ userId, ...(needsPhone && { phone }), ...(needsOwner && { isOwner: true as const }), needsPassword }] : [];
  });
}

/** A number of the group that somebody else has already. Undefined if there is none. */
export function findTakenPhone(stored: readonly StoredAccess[], access: readonly TrainingAccess[]): Pick<StoredAccess, 'userId' | 'phone'> | undefined {
  const isOfGroup = (userId: string) => access.some((one) => one.userId === userId);
  return stored.find(({ userId, phone }) => !isOfGroup(userId) && access.some((one) => one.phone === phone));
}

/** Everybody in the database. Call it in the turn of the people. */
export async function readAccess(transaction: NodePgDatabase): Promise<StoredAccess[]> {
  const { users, userAccess, userPasswords } = tables;
  const rows = await transaction
    .select({ userId: users.id, phone: userAccess.phone, isOwner: userAccess.isOwner, passwordOf: userPasswords.userId })
    .from(users)
    .leftJoin(userAccess, eq(userAccess.userId, users.id))
    .leftJoin(userPasswords, eq(userPasswords.userId, users.id));
  return rows.map(({ userId, phone, isOwner, passwordOf }) => ({ userId, phone, isOwner: isOwner ?? false, hasPassword: passwordOf !== null }));
}

/** Lets the people of the group sign in. Returns how many of them have got something. Nobody is asked to hash anything that is there. */
export async function completeAccess(transaction: NodePgDatabase, { access = [] }: TrainingGroup): Promise<number> {
  await waitForPeople(transaction);
  const { userAccess, userPasswords } = tables;
  const missing = findMissingAccess(await readAccess(transaction), access);
  for (const { userId, needsPassword, ...change } of missing) {
    if (Object.keys(change).length > 0) await transaction.insert(userAccess).values({ userId, ...change }).onConflictDoUpdate({ target: userAccess.userId, set: change });
    if (needsPassword) await transaction.insert(userPasswords).values({ userId, passwordHash: await hashPassword(TRAINING_PASSWORD) });
  }
  return missing.length;
}
