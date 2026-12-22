import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT, LISTEN_HOST, startServer } from './app.js';

export * from './app.js';
export * from './platform.js';
export * from './logger.js';

function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  const port = Number.parseInt(process.env['LMT_PORT'] ?? '', 10) || DEFAULT_PORT;
  startServer({ port, manifestPath: process.env['LMT_MANIFEST'], echo: (l) => console.log(l) })
    .then((app) => {
      const addr = app.server.address();
      const shown = typeof addr === 'object' && addr ? addr.port : port;
      console.log(`Laptop Migration Toolkit: http://${LISTEN_HOST}:${shown}`);
    })
    .catch((e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 1;
    });
}
