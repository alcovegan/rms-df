import { readPhone } from '@rms/domain';
import { and, eq, gt, lte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { type Database, readClock } from '../database/database.ts';
import { signInFailures, userAccess, userPasswords, userRoles, users, userSessions } from '../database/schema.ts';
import { waitForAttemptsOf, waitForPeople } from '../database/turns.ts';
import { type Attempt, judgeAttempt } from './guessing.ts';
import type { SignedInUser } from './identify-user.ts';
import { isPasswordOf } from './password-hash.ts';
import { BUSY_RETRY_SECONDS, type InTurn, TooBusyError } from './password-queue.ts';
import { SESSION_DAYS } from './session-cookie.ts';
import { selectRole } from './stored-role.ts';
import { createToken, hashToken, isToken } from './token.ts';

/** Somebody could try one number after the other. Beyond that the oldest are forgotten: nobody gains a guess by that, it takes longer than the longest wait. */
const MOST_REMEMBERED_NUMBERS = 100_000;
/** Deleted at one attempt, so that none of them takes long. */
const MOST_FORGOTTEN_AT_ONCE = 1_000;

export interface SignedIn {
  readonly user: SignedInUser;
  /** Told only now, and only to the browser: the database keeps its hash. */
  readonly token: string;
}

export interface SigningIn {
  /** As it was typed. */
  readonly phone: string;
  readonly password: string;
  /** What the browser has as its session so far. The new one replaces it. */
  readonly earlierSession: string | undefined;
}

export type SignInOutcome =
  | ({ readonly state: 'signed_in' } & SignedIn)
  | { readonly state: 'refused'; readonly reason: 'wrong_phone_or_password' }
  | { readonly state: 'refused'; readonly reason: 'too_many_attempts'; readonly retryAfterSeconds: number };

export interface SessionStore {
  /** Who is signed in with this token right now, by the clock of the database, and what they may do. */
  readonly findSession: (token: string) => Promise<SignedInUser | undefined>;
  readonly signIn: (attempt: SigningIn) => Promise<SignInOutcome>;
  readonly endSession: (token: string) => Promise<void>;
}

const SIGNED_IN = {
  id: users.id,
  name: users.name,
  position: users.position,
  phone: userAccess.phone,
  isOwner: sql<boolean>`coalesce(${userAccess.isOwner}, false)`,
  role: selectRole('group'),
};

export async function findSignedIn(database: NodePgDatabase, userId: string): Promise<SignedInUser | undefined> {
  const [user] = await database
    .select(SIGNED_IN)
    .from(users)
    .leftJoin(userAccess, eq(userAccess.userId, users.id))
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .where(eq(users.id, userId));
  return user;
}

async function deleteSession(database: NodePgDatabase, token: string | undefined): Promise<void> {
  if (token !== undefined && isToken(token)) await database.delete(userSessions).where(eq(userSessions.tokenHash, hashToken(token)));
}

/** Only in the turn of the people. Returns the token. Sessions that are over go along: nobody else would ever delete them. */
export async function beginSession(transaction: NodePgDatabase, userId: string, earlierSession: string | undefined): Promise<string> {
  const token = createToken();
  await deleteSession(transaction, earlierSession);
  await transaction.delete(userSessions).where(lte(userSessions.expiresAt, sql`clock_timestamp()`));
  await transaction.insert(userSessions).values({ tokenHash: hashToken(token), userId, expiresAt: sql`clock_timestamp() + make_interval(days => ${SESSION_DAYS})` });
  return token;
}

/** Neither the numbers of yesterday nor more of them than fit in. A row that somebody is just writing is left to the next time. */
async function forgetFailures(transaction: NodePgDatabase): Promise<void> {
  await transaction.execute(sql`
    delete from ${signInFailures} where phone in (
      select phone from ${signInFailures}
      where last_at <= clock_timestamp() - interval '1 day'
        or last_at <= (select last_at from ${signInFailures} order by last_at desc offset ${MOST_REMEMBERED_NUMBERS} limit 1)
      limit ${MOST_FORGOTTEN_AT_ONCE} for update skip locked
    )`);
}

/** Writes the attempt down as a failure before anybody knows how it ends. A success deletes that again. */
function beginAttempt(inShortTransaction: Database['inShortTransaction'], phone: string): Promise<Attempt> {
  return inShortTransaction(async (transaction) => {
    await waitForAttemptsOf(transaction, phone);
    const [before] = await transaction.select().from(signInFailures).where(eq(signInFailures.phone, phone));
    const attempt = judgeAttempt(before, new Date(await readClock(transaction)));
    if (!attempt.isAllowed) return attempt;
    const { failures } = attempt;
    await forgetFailures(transaction);
    await transaction.insert(signInFailures).values({ phone, ...failures }).onConflictDoUpdate({ target: signInFailures.phone, set: failures });
    return attempt;
  });
}

export interface SessionStoreOptions extends Pick<Database, 'api' | 'inShortTransaction'> {
  readonly inTurn: InTurn;
}

export function createSessionStore({ api, inShortTransaction, inTurn }: SessionStoreOptions): SessionStore {
  const tryPassword = async ({ phone: typed, password, earlierSession }: SigningIn): Promise<SignInOutcome> => {
    const WRONG: SignInOutcome = { state: 'refused', reason: 'wrong_phone_or_password' };
    const phone = readPhone(typed);
    if (phone === undefined) {
      await isPasswordOf(undefined, password);
      return WRONG;
    }
    const attempt = await beginAttempt(inShortTransaction, phone);
    if (!attempt.isAllowed) return { state: 'refused', reason: 'too_many_attempts', retryAfterSeconds: attempt.retryAfterSeconds };
    const [known] = await api
      .select({ userId: userPasswords.userId, passwordHash: userPasswords.passwordHash })
      .from(userAccess)
      .innerJoin(userPasswords, eq(userPasswords.userId, userAccess.userId))
      .where(eq(userAccess.phone, phone));
    if (!(await isPasswordOf(known?.passwordHash, password)) || !known) return WRONG;
    return inShortTransaction(async (transaction): Promise<SignInOutcome> => {
      await waitForPeople(transaction);
      // While the password was being checked, somebody may have set another one, which ends every session of before.
      const [still] = await transaction
        .select({ userId: userPasswords.userId })
        .from(userPasswords)
        .innerJoin(userAccess, eq(userAccess.userId, userPasswords.userId))
        .where(and(eq(userPasswords.userId, known.userId), eq(userPasswords.passwordHash, known.passwordHash), eq(userAccess.phone, phone)));
      const user = still && (await findSignedIn(transaction, known.userId));
      if (!user) return WRONG;
      await transaction.delete(signInFailures).where(eq(signInFailures.phone, phone));
      return { state: 'signed_in', user, token: await beginSession(transaction, user.id, earlierSession) };
    });
  };

  return {
    async findSession(token) {
      if (!isToken(token)) return undefined;
      const [user] = await api
        .select(SIGNED_IN)
        .from(userSessions)
        .innerJoin(users, eq(users.id, userSessions.userId))
        .leftJoin(userAccess, eq(userAccess.userId, users.id))
        .leftJoin(userRoles, eq(userRoles.userId, users.id))
        .where(and(eq(userSessions.tokenHash, hashToken(token)), gt(userSessions.expiresAt, sql`clock_timestamp()`)));
      return user;
    },

    // The whole attempt waits for its turn and not only the calculation: this also keeps anybody from filling the table quickly.
    async signIn(attempt) {
      try {
        return await inTurn(() => tryPassword(attempt));
      } catch (error) {
        if (error instanceof TooBusyError) return { state: 'refused', reason: 'too_many_attempts', retryAfterSeconds: BUSY_RETRY_SECONDS };
        throw error;
      }
    },

    endSession: (token) => deleteSession(api, token),
  };
}
