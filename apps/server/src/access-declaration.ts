import type { AccessDeclaration } from '@rms/domain';
import { findAccessProblem } from '@rms/domain';
import type { FastifyInstance } from 'fastify';

const PLACES = ['venues', 'group', 'none'] as const;

/** What a person needs to use a route, and whose data it is about. */
export type RouteAccess = AccessDeclaration & {
  /** Each of them is enough as well. */
  readonly or?: readonly AccessDeclaration[];
  /**
   * `venues`: the data belong to venues, and the handler has to ask for the scope, see `scopeOf`. `group`: common to the group,
   * so whoever records needs a role for all of it. `none`: about the system or about whoever asks, for everybody.
   */
  readonly place: (typeof PLACES)[number];
};

declare module 'fastify' {
  interface FastifyContextConfig {
    readonly access: RouteAccess;
  }
}

/** Only the system and what works without signing in are for everybody. And nobody has the system with a role. */
function findPlaceProblem({ section, or = [], place }: Partial<RouteAccess>, isOpen: boolean): string | undefined {
  if (place === undefined || !PLACES.includes(place)) return 'no place is declared';
  if (place === 'none') return section === 'system' || isOpen ? undefined : `section "${section}" needs a place`;
  return [section, ...or.map((one) => one.section)].includes('system') ? 'section "system" has no place' : undefined;
}

/**
 * Refuses every later route that does not say which section and level it needs and whose data it is about, so the server does
 * not start with it. Call it before the first route.
 */
export function requireAccessDeclarations(app: Pick<FastifyInstance, 'addHook'>): void {
  app.addHook('onRoute', ({ method, url, config }) => {
    const access = config?.access;
    const problem =
      findAccessProblem(access) ?? access?.or?.map(findAccessProblem).find((one) => one !== undefined) ?? findPlaceProblem(access ?? {}, config?.isOpen ?? false);
    if (problem === undefined) return;
    throw new Error(
      `${[method].flat().join(', ')} ${url}: ${problem}. Every route needs config: { access: { section, level, place } }, ` +
        'see docs/conventions.md',
    );
  });
}
