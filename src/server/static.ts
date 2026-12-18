import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
};

export interface StaticFile {
  body: Buffer;
  contentType: string;
}

/**
 * Resolves a request path to a file under `root`. Unknown paths without an extension
 * fall back to index.html (single-page app). Returns undefined when nothing matches.
 */
export function readStatic(root: string, urlPath: string): StaticFile | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0] ?? '/');
  } catch {
    return undefined;
  }
  const base = resolve(root);
  const target = resolve(join(base, normalize(decoded === '/' ? 'index.html' : decoded)));
  if (target !== base && !target.startsWith(base + sep)) return undefined;
  const isFile = (p: string): boolean => existsSync(p) && statSync(p).isFile();
  let file = isFile(target) ? target : undefined;
  if (!file && extname(decoded) === '') {
    const index = join(base, 'index.html');
    if (isFile(index)) file = index;
  }
  if (!file) return undefined;
  return {
    body: readFileSync(file),
    contentType: TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
  };
}
