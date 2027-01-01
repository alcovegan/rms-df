import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { Database } from '../database/database.ts';
import { auditLog, signInFailures, userAccess, userInvitations, userPasswords, users, userSessions } from '../database/schema.ts';
import { waitForPeople } from '../database/turns.ts';
import { refuse, type Refused } from '../stock/document-store.ts';
import { hashPassword } from './password-hash.ts';
import type { InTurn } from './password-queue.ts';
import { beginSession, findSignedIn, type SignedIn } from './session-store.ts';
import { createToken, hashToken, isToken } from './token.ts';

export const INVITATION_DAYS = 3;

export interface Invitation {
  /** Told only now: the database keeps its hash. */
  readonly token: string;
  /** ISO 8601 in UTC. */
  readonly expiresAt: string;
}

export type InvitationRefusal = Refused<'not_found' | 'phone_missing'>;
export type InvitationOutcome = ({ readonly state: 'given' } & Invitation) | InvitationRefusal;

/** Whom a link is for. */
export interface InvitedPerson {
  readonly name: string;
  readonly phone: string;
}

export interface Acceptance {
  readonly token: string;
  readonly password: string;
  /** What the browser has as its session so far, maybe of somebody else. */
  readonly earlierSession: string | undefined;
}

export interface InvitationStore {
  /** Earlier links of the person stop working. */
  readonly giveInvitation: (userId: string, authorId: string) => Promise<InvitationOutcome>;
  /** Undefined: the link does not work, and nobody is told why. */
  readonly lookAtInvitation: (token: string) => Promise<InvitedPerson | undefined>;
  /** Sets the password, ends every session of the person and begins a new one, or does nothing at all. Undefined as above. */
  readonly acceptInvitation: (acceptance: Acceptance) => Promise<SignedIn | undefined>;
}

export interface WhoInvites {
  readonly userId: string;
  readonly name: string;
  /** Undefined: a command on the server. */
  readonly authorId: string | undefined;
}

/** Only for somebody with a phone, and only in the turn of the people. */
export async function writeInvitation(transaction: NodePgDatabase, { userId, name, authorId }: WhoInvites): Promise<Invitation> {
  const token = createToken();
  await transaction
    .update(userInvitations)
    .set({ cancelledAt: sql`clock_timestamp()` })
    .where(and(eq(userInvitations.userId, userId), isNull(userInvitations.usedAt), isNull(userInvitations.cancelledAt)));
  const [row] = await transaction
    .insert(userInvitations)
    .values({ userId, tokenHash: hashToken(token), createdBy: authorId ?? null, expiresAt: sql`clock_timestamp() + make_interval(days => ${INVITATION_DAYS})` })
    .returning({ expiresAt: userInvitations.expiresAt });
  if (!row) throw new Error('The database has returned no invitation');
  await transaction.insert(auditLog).values({
    userId: authorId ?? userId,
    action: 'invitation_given',
    content: { invitedUserId: userId, name, ...(authorId === undefined && { byCommand: true as const }), lines: [] },
  });
  return { token, expiresAt: row.expiresAt.toISOString() };
}

const isStillGood = (tokenHash: string) =>
  and(
    eq(userInvitations.tokenHash, tokenHash),
    isNull(userInvitations.usedAt),
    isNull(userInvitations.cancelledAt),
    gt(userInvitations.expiresAt, sql`clock_timestamp()`),
  );

export interface InvitationStoreOptions extends Pick<Database, 'api' | 'inShortTransaction'> {
  readonly inTurn: InTurn;
}

export function createInvitationStore({ api, inShortTransaction, inTurn }: InvitationStoreOptions): InvitationStore {
  const lookAtInvitation: InvitationStore['lookAtInvitation'] = async (token) => {
    if (!isToken(token)) return undefined;
    const [person] = await api
      .select({ name: users.name, phone: userAccess.phone })
      .from(userInvitations)
      .innerJoin(users, eq(users.id, userInvitations.userId))
      .innerJoin(userAccess, eq(userAccess.userId, users.id))
      .where(isStillGood(hashToken(token)));
    return person?.phone ? { name: person.name, phone: person.phone } : undefined;
  };

  return {
    lookAtInvitation,

    giveInvitation: (userId, authorId) =>
      inShortTransaction(async (transaction): Promise<InvitationOutcome> => {
        await waitForPeople(transaction);
        const [person] = await transaction
          .select({ name: users.name, phone: userAccess.phone })
          .from(users)
          .leftJoin(userAccess, eq(userAccess.userId, users.id))
          .where(eq(users.id, userId));
        if (!person) return refuse('not_found');
        if (person.phone === null) return refuse('phone_missing');
        return { state: 'given', ...(await writeInvitation(transaction, { userId, name: person.name, authorId })) };
      }),

    async acceptInvitation({ token, password, earlierSession }) {
      // First of all: nobody can make the server calculate without a link that works.
      if (!(await lookAtInvitation(token))) return undefined;
      // And before the transaction: nobody else has to wait for it.
      const passwordHash = await inTurn(() => hashPassword(password));
      return inShortTransaction(async (transaction) => {
        await waitForPeople(transaction);
        const usedAt = sql`clock_timestamp()`;
        const [used] = await transaction.update(userInvitations).set({ usedAt }).where(isStillGood(hashToken(token))).returning({ userId: userInvitations.userId });
        if (!used) return undefined;
        const { userId } = used;
        await transaction
          .insert(userPasswords)
          .values({ userId, passwordHash })
          .onConflictDoUpdate({ target: userPasswords.userId, set: { passwordHash, setAt: sql`clock_timestamp()` } });
        await transaction.delete(userSessions).where(eq(userSessions.userId, userId));
        const user = await findSignedIn(transaction, userId);
        if (user?.phone) await transaction.delete(signInFailures).where(eq(signInFailures.phone, user.phone));
        if (!user) throw new Error('The invited person is gone');
        await transaction.insert(auditLog).values({ userId, action: 'password_set', content: { passwordOfUserId: userId, lines: [] } });
        return { user, token: await beginSession(transaction, userId, earlierSession) };
      });
    },
  };
}
