import type { AccessDeclaration } from '@rms/domain';
import { findAccessProblem } from '@rms/domain';
import type { FastifyInstance } from 'fastify';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** What a person needs to use the route. It is not enforced yet: that comes together with the roles, ticket 19. */
    readonly access: AccessDeclaration;
  }
}

/**
 * Refuses every later route that does not say which section and level it needs, so the server does not start with it.
 * Call it before the first route.
 */
export function requireAccessDeclarations(app: Pick<FastifyInstance, 'addHook'>): void {
  app.addHook('onRoute', ({ method, url, config }) => {
    const problem = findAccessProblem(config?.access);
    if (problem === undefined) return;
    throw new Error(
      `${[method].flat().join(', ')} ${url}: ${problem}. Every route needs config: { access: { section, level } }, ` +
        'see docs/conventions.md',
    );
  });
}
