import { createServer, type ViteDevServer } from 'vite';

/** Starts the development server of Vite. "pnpm dev" runs this file instead of the `vite` command because of the end. */
let server: ViteDevServer | undefined;

/** Vite itself reacts to SIGTERM. This is about "pnpm dev" being killed: nobody would send a signal then. */
function endWithParent(): void {
  if (!server) process.exit(1);
  server.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
}

// Before anything slow. The parent may be gone even earlier, while the modules were loading: that event is lost.
process.once('disconnect', endWithParent);
if (process.connected === false) process.exit(1);

server = await createServer({ configFile: 'vite.config.ts' });
await server.listen();
server.printUrls();
