import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { MigrationItem } from '../src/core/types.js';
import { expandEnv } from '../src/runner/env.js';
import type { ProcessExec } from '../src/runner/process.js';
import { buildServer } from '../src/server/index.js';
import { detectPlatform } from '../src/server/platform.js';
import { collapseEnv, isUnderAppData } from '../src/server/settingsSupport.js';

const pkg = (id: string, name: string): MigrationItem => ({
  id,
  kind: 'package',
  category: 'Applications',
  name,
  source: ['registry'],
  details: { installDate: '2020-01-01' },
});

const exec: ProcessExec = async (script) => {
  const id = /([^\\/]+)\.ps1$/.exec(script)?.[1] ?? '';
  const items = id === 'registry-programs' ? [pkg('app1', 'Visual Studio Code'), pkg('app2', 'Acme Tool')] : [];
  return { exitCode: 0, stdout: JSON.stringify(items), stderr: '', timedOut: false };
};

describe('expandEnv and collapseEnv', () => {
  it('expands known variables case-insensitively and leaves unknown ones', () => {
    expect(expandEnv('%appdata%\\x\\%NOPE%', { APPDATA: 'C:\\R' })).toBe('C:\\R\\x\\%NOPE%');
  });

  it('turns paths under AppData back into variable form', () => {
    const env = { APPDATA: 'C:\\Users\\u\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' };
    expect(collapseEnv('C:\\Users\\u\\AppData\\Local\\Acme', env)).toBe('%LOCALAPPDATA%\\Acme');
    expect(collapseEnv('C:\\Users\\u\\AppData\\Roaming\\Acme\\cfg', env)).toBe('%APPDATA%\\Acme\\cfg');
    expect(collapseEnv('D:\\other', env)).toBe('D:\\other');
    expect(isUnderAppData('%APPDATA%\\Acme', env)).toBe(true);
    expect(isUnderAppData('C:\\Windows', env)).toBe(false);
    expect(isUnderAppData('%APPDATA%\\..\\..\\Desktop', env)).toBe(false);
  });
});

describe('Settings Catalog and Settings Discovery in the server (Requirement 5)', () => {
  const saved = { APPDATA: process.env['APPDATA'], LOCALAPPDATA: process.env['LOCALAPPDATA'] };
  const apps: FastifyInstance[] = [];
  let dir = '';

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lmt-settings-'));
    mkdirSync(join(dir, 'Roaming', 'Code', 'User'), { recursive: true });
    writeFileSync(join(dir, 'Roaming', 'Code', 'User', 'settings.json'), '{}');
    mkdirSync(join(dir, 'Local', 'Acme'), { recursive: true });
    mkdirSync(join(dir, 'Local', 'Unrelated'), { recursive: true });
    process.env['APPDATA'] = join(dir, 'Roaming');
    process.env['LOCALAPPDATA'] = join(dir, 'Local');
    mkdirSync(join(dir, 'root', 'catalog'), { recursive: true });
    writeFileSync(
      join(dir, 'root', 'catalog', 'settings.yaml'),
      "entries:\n  - app: Visual Studio Code\n    match: 'visual studio code'\n    locations:\n      - path: '%APPDATA%\\Code\\User\\settings.json'\n        safeToCopy: true\n      - path: '%APPDATA%\\Code\\Missing'\n        safeToCopy: true\n",
    );
  });

  afterEach(async () => {
    while (apps.length) await apps.pop()?.close();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const make = async (): Promise<FastifyInstance> => {
    const app = buildServer({
      root: join(dir, 'root'),
      logDir: join(dir, 'logs'),
      uiDir: join(dir, 'ui'),
      dataDir: join(dir, 'data'),
      exec,
      platform: detectPlatform('win32', '10.0.22631'),
    });
    apps.push(app);
    await app.inject({ method: 'POST', url: '/api/audit', payload: {} });
    return app;
  };

  it('creates settings items only for catalogued locations that exist', async () => {
    const app = await make();
    const inv = (await app.inject({ method: 'GET', url: '/api/inventory' })).json() as { items: { item: MigrationItem }[] };
    const settings = inv.items.map((r) => r.item).filter((i) => i.source.includes('settings-catalog'));
    expect(settings.map((i) => i.details['path'])).toEqual(['%APPDATA%\\Code\\User\\settings.json']);
  });

  it('lists only uncatalogued apps, finds unverified candidates, and records a confirmed one', async () => {
    const app = await make();
    const list = (await app.inject({ method: 'GET', url: '/api/settings/apps' })).json() as { apps: { itemId: string; name: string }[] };
    expect(list.apps.map((a) => a.name)).toEqual(['Acme Tool']);

    const cand = (await app.inject({ method: 'GET', url: '/api/settings/candidates?itemId=app2' })).json() as {
      verified: boolean;
      candidates: { path: string; verified: boolean }[];
    };
    expect(cand.verified).toBe(false);
    expect(cand.candidates.map((c) => c.path).sort()).toEqual(
      ['%APPDATA%\\Code', '%LOCALAPPDATA%\\Acme', '%LOCALAPPDATA%\\Unrelated'].sort(),
    );
    expect(cand.candidates.every((c) => c.verified === false)).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/api/settings/candidates?itemId=app1' })).statusCode).toBe(404);

    const outside = await app.inject({
      method: 'POST',
      url: '/api/settings/confirm',
      payload: { itemId: 'app2', path: 'C:\\Windows' },
    });
    expect(outside.statusCode).toBe(400);

    const ok = await app.inject({
      method: 'POST',
      url: '/api/settings/confirm',
      payload: { itemId: 'app2', path: '%LOCALAPPDATA%\\Acme', safeToCopy: true },
    });
    expect(ok.statusCode).toBe(200);
    const file = join(dir, 'root', 'catalog.user', 'settings.user.yaml');
    expect(existsSync(file)).toBe(true);
    // YAML writes each backslash as two.
    expect(readFileSync(file, 'utf8')).toContain('%LOCALAPPDATA%\\\\Acme');

    const inv = (await app.inject({ method: 'GET', url: '/api/inventory' })).json() as { items: { item: MigrationItem }[] };
    expect(inv.items.some((r) => r.item.name.includes('Acme Tool settings'))).toBe(true);
    const after = (await app.inject({ method: 'GET', url: '/api/settings/apps' })).json() as { apps: unknown[] };
    expect(after.apps).toEqual([]);
  });
});
