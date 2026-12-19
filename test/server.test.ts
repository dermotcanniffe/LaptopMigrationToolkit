import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { LISTEN_HOST, buildServer, startServer, type ServerOptions } from '../src/server/index.js';
import { detectPlatform } from '../src/server/platform.js';
import { openBundle } from '../src/core/secrets.js';
import type { MigrationItem } from '../src/core/types.js';
import type { ProcessExec } from '../src/runner/process.js';

const SECRET_VALUE = 'hunter2-very-secret';

const item = (over: Partial<MigrationItem> & Pick<MigrationItem, 'id' | 'kind' | 'name'>): MigrationItem => ({
  category: 'Packages',
  source: ['winget'],
  details: {},
  ...over,
});

const ITEMS: Record<string, MigrationItem[]> = {
  winget: [item({ id: 'a1', kind: 'package', name: 'Git', installedVersion: '2.0', availableVersion: '2.1' })],
  secrets: [
    item({
      id: 's1',
      kind: 'secret',
      name: 'id_rsa',
      category: 'Secrets',
      source: ['secrets'],
      secretRef: { name: 'id_rsa', type: 'ssh-key', sourcePath: 'C:\\Users\\u\\.ssh\\id_rsa' },
    }),
  ],
  'git-repos': [
    item({
      id: 'r1',
      kind: 'repo',
      name: 'proj',
      category: 'DataLocations',
      source: ['git'],
      details: { path: 'C:\\code\\proj', dirty: true, unpushedCommits: 0, stashes: 0 },
    }),
  ],
};

const fakeExec: ProcessExec = async (script) => {
  const id = /([^\\/]+)\.ps1$/.exec(script)?.[1] ?? '';
  return { exitCode: 0, stdout: JSON.stringify(ITEMS[id] ?? []), stderr: '', timedOut: false };
};

const apps: FastifyInstance[] = [];
function make(extra: ServerOptions = {}): { app: FastifyInstance; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'lmt-server-'));
  const app = buildServer({
    root: process.cwd(),
    logDir: join(dir, 'logs'),
    uiDir: join(dir, 'ui'),
    exec: fakeExec,
    readSecret: () => SECRET_VALUE,
    platform: detectPlatform('win32', '10.0.22631'),
    ...extra,
  });
  apps.push(app);
  return { app, dir };
}

afterEach(async () => {
  while (apps.length) await apps.pop()?.close();
});

describe('server', () => {
  it('listens on 127.0.0.1 only', async () => {
    const app = await startServer({ port: 0, logDir: join(tmpdir(), 'lmt-listen-logs'), exec: fakeExec });
    apps.push(app);
    const addr = app.server.address();
    expect(LISTEN_HOST).toBe('127.0.0.1');
    expect(typeof addr === 'object' && addr?.address).toBe('127.0.0.1');
  });

  it('reports a warning when not on Windows 11', async () => {
    const win10 = make({ platform: detectPlatform('win32', '10.0.19045') });
    const res = await win10.app.inject({ method: 'GET', url: '/api/status' });
    expect(res.json().windows11).toBe(false);
    expect(res.json().warning).toMatch(/Windows 11/);
    const win11 = make();
    expect((await win11.app.inject({ method: 'GET', url: '/api/status' })).json().warning).toBeUndefined();
    expect(detectPlatform('linux', '6.1.0').windows11).toBe(false);
  });

  it('returns 409 for inventory before an audit', async () => {
    const { app } = make();
    expect((await app.inject({ method: 'GET', url: '/api/inventory' })).statusCode).toBe(409);
  });

  it('audits, lists inventory, overrides, coverage, plan, verify and logs', async () => {
    const { app, dir } = make({ manifestPath: join(tmpdir(), `lmt-m-${Date.now()}`, 'manifest.json') });
    const audit = await app.inject({ method: 'POST', url: '/api/audit', payload: {} });
    expect(audit.statusCode).toBe(200);
    // The three collected items, plus any Settings Catalog items for apps that exist on the machine running the test.
    expect(audit.json().itemCount).toBeGreaterThanOrEqual(3);
    expect(existsSync(audit.json().manifestPath)).toBe(true);

    const inv = (await app.inject({ method: 'GET', url: '/api/inventory' })).json();
    const git = inv.items.find((r: { item: { id: string } }) => r.item.id === 'a1');
    expect(git.disposition).toBe('ReinstallFresh');
    expect(git.flags).toContain('newerVersion');

    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/items/a1',
      payload: { disposition: 'Skip' },
    });
    expect(patch.json().override.disposition).toBe('Skip');
    expect((await app.inject({ method: 'PATCH', url: '/api/items/nope', payload: { reset: true } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PATCH', url: '/api/items/a1', payload: { disposition: 'Bad' } })).statusCode).toBe(400);

    const cov = (await app.inject({ method: 'GET', url: '/api/coverage' })).json();
    expect(cov.repos[0].risk).toContain('dirty');

    const plan = (await app.inject({ method: 'POST', url: '/api/plan' })).json();
    expect(plan.steps.some((s: { itemId: string }) => s.itemId === 'a1')).toBe(false);

    const ver = (await app.inject({ method: 'POST', url: '/api/verify', payload: {} })).json();
    expect(ver.entries.length).toBeGreaterThan(0);

    const logs = (await app.inject({ method: 'GET', url: '/api/logs' })).json();
    expect(logs.lines.join('\n')).toContain('Collector winget');
    expect(readdirSync(join(dir, 'logs')).length).toBeGreaterThan(0);
  });

  it('exports an encrypted Secret Bundle to the chosen path and keeps values out of logs', async () => {
    const { app, dir } = make();
    await app.inject({ method: 'POST', url: '/api/audit', payload: {} });
    const dest = join(dir, 'out', 'bundle.lmtsb');
    const bad = await app.inject({
      method: 'POST',
      url: '/api/secrets/export',
      payload: { destinationPath: 'relative.bin', passphrase: 'pw' },
    });
    expect(bad.statusCode).toBe(400);
    const res = await app.inject({
      method: 'POST',
      url: '/api/secrets/export',
      payload: { destinationPath: dest, passphrase: 'correct horse' },
    });
    expect(res.json().exported).toBe(1);
    const entries = openBundle(new Uint8Array(readFileSync(dest)), 'correct horse');
    expect(entries[0]?.value).toBe(SECRET_VALUE);
    const logText = (await app.inject({ method: 'GET', url: '/api/logs' })).body;
    expect(logText).not.toContain(SECRET_VALUE);
    expect(logText).not.toContain('correct horse');
  });

  it('runs restore through the injected runner and honours dryRun and pause', async () => {
    const calls: boolean[] = [];
    const { app } = make({
      restoreRunner: async (_plan, state, opts) => {
        calls.push(opts.dryRun);
        return { ...state, log: [{ timestamp: 'now', stepId: 'x', outcome: 'dry-run', message: 'ok' }] };
      },
    });
    await app.inject({ method: 'POST', url: '/api/audit', payload: {} });
    const dry = await app.inject({ method: 'POST', url: '/api/restore', payload: { dryRun: true } });
    expect(dry.json().state.log[0].outcome).toBe('dry-run');
    expect(calls).toEqual([true]);
    expect((await app.inject({ method: 'POST', url: '/api/restore/pause' })).json().paused).toBe(true);
  });

  it('exposes restore steps in the inventory and annotates peripherals', async () => {
    const withPeripherals: Record<string, MigrationItem[]> = {
      ...ITEMS,
      peripherals: [
        item({
          id: 'p1',
          kind: 'peripheral',
          name: 'SpaceMouse',
          category: 'Peripherals',
          source: ['pnp'],
          details: { bus: 'usb', vendorId: '256f', productId: 'c635', instanceId: 'USB\\VID_256F&PID_C635\\1' },
        }),
      ],
    };
    const exec: ProcessExec = async (script) => {
      const id = /([^\\/]+)\.ps1$/.exec(script)?.[1] ?? '';
      return { exitCode: 0, stdout: JSON.stringify(withPeripherals[id] ?? []), stderr: '', timedOut: false };
    };
    const { app } = make({ exec });
    await app.inject({ method: 'POST', url: '/api/audit', payload: {} });
    const inv = (await app.inject({ method: 'GET', url: '/api/inventory' })).json();
    const git = inv.items.find((r: { item: { id: string } }) => r.item.id === 'a1');
    expect(git.step.command).toContain('winget install');
    const pc = inv.items.find((r: { item: { id: string } }) => r.item.id === 'p1');
    expect(pc.item.peripheralClass).toBe('personal');
    expect(pc.checklist).toBeTruthy();

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/peripherals/p1/annotation',
      payload: { note: 'Needs 3Dconnexion driver', url: 'https://3dconnexion.com', disposition: 'Manual' },
    });
    expect(res.statusCode).toBe(200);
    const after = (await app.inject({ method: 'GET', url: '/api/inventory' })).json();
    const row = after.items.find((r: { item: { id: string } }) => r.item.id === 'p1');
    expect(row.item.details.annotation.note).toBe('Needs 3Dconnexion driver');
    expect(row.override.disposition).toBe('Manual');
    expect(
      (await app.inject({ method: 'PATCH', url: '/api/peripherals/a1/annotation', payload: { note: 'x' } })).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: 'PATCH', url: '/api/peripherals/p1/annotation', payload: { disposition: 'Bad' } })).statusCode,
    ).toBe(400);
  });

  it('serves the built UI when present and falls back to 404 for unknown API paths', async () => {
    const { app, dir } = make();
    mkdirSync(join(dir, 'ui'), { recursive: true });
    writeFileSync(join(dir, 'ui', 'index.html'), '<h1>ui</h1>');
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<h1>ui</h1>');
    expect((await app.inject({ method: 'GET', url: '/..%2f..%2fpackage.json' })).statusCode).not.toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/nothing' })).statusCode).toBe(404);
  });
});
