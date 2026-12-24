import { createServer } from 'vite';

/** Starts the development server of Vite. "pnpm dev" runs this file instead of the `vite` command because of the end. */
const server = await createServer({ configFile: 'vite.config.ts' });
await server.listen();
server.printUrls();

// Vite itself reacts to SIGTERM. This is about "pnpm dev" being killed: nobody would send a signal then.
process.once('disconnect', () => {
  server.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
});
