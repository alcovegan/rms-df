import { defineConfig } from 'vitest/config';

/** Separate from vite.config.ts: that one needs the ports of a running system. */
export default defineConfig({ test: { include: ['src/**/*.test.ts'] } });
