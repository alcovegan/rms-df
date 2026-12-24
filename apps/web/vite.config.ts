import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type ServerOptions } from 'vite';

const HOST = '127.0.0.1';

/** The defaults live in `scripts/settings.ts`, "pnpm dev" passes them on. */
function readPort(name: 'PORT' | 'WEB_PORT'): number {
  const port = Number(process.env[name]);
  if (!Number.isInteger(port) || port <= 0) throw new Error(`${name} is not set. Start the system with "pnpm dev"`);
  return port;
}

function developmentServer(): ServerOptions {
  return {
    host: HOST,
    port: readPort('WEB_PORT'),
    strictPort: true,
    // The page and the API share one address, so the browser needs no CORS.
    proxy: { '/api': { target: `http://${HOST}:${readPort('PORT')}` } },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  plugins: [react(), tailwindcss()],
  resolve: { tsconfigPaths: true },
  ...(command === 'serve' && !isPreview ? { server: developmentServer() } : {}),
}));
