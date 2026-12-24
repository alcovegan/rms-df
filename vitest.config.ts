import { defineConfig } from 'vitest/config';

/** The folder `scenarios/` is left out on purpose: Playwright runs it. */
export default defineConfig({ test: { projects: ['packages/*', 'apps/*', 'scripts', 'checks'] } });
