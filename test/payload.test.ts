import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildPlan, DEFAULT_PLAN_RULES, payloadSegment } from '../src/core/plan.js';
import { sealBundle } from '../src/core/secrets.js';
import { CURRENT_SCHEMA_VERSION, type Manifest, type MigrationItem } from '../src/core/types.js';
import { buildServer } from '../src/server/index.js';
import { exportPayload, payloadRelPath } from '../src/server/payload.js';
import { detectPlatform } from '../src/server/platform.js';
import type { ProcessExec } from '../src/runner/process.js';

const item = (over: Partial<MigrationItem> & Pick<MigrationItem, 'id' | 'kind' | 'name'>): MigrationItem => ({
  category: 'ApplicationSettings',
  source: ['settings'],
  details: {},
  ...over,
});

const manifestOf = (items: MigrationItem[]): Manifest => ({
  schemaVersion: CURRENT_SCHEMA_VERSION,
  createdAt: '2025-01-01T00:00:00.000Z',
  sourceDevice: { name: 'old', os: 'win32', osBuild: '10.0.22631' },
  items,
  overrides: Object.fromEntries(items.map((i) => [i.id, { itemId: i.id, disposition: 'Migrate', rationale: 'test' }])),
  coverageDecisions: {},
  collectorReport: [],
});

function plan(items: MigrationItem[]): ReturnType<typeof buildPlan> {
  return buildPlan(manifestOf(items), DEFAULT_PLAN_RULES);
}

describe('payloadSegment', () => {
  it('removes separators, reserved characters and dot-only names', () => {
    expect(payloadSegment('a/b\\c:d')).toBe('a_b_c_d');
    expect(payloadSegment('..')).toBe('_');
    expect(payloadSegment('')).toBe('_');
    expect(payloadSegment('.gitconfig')).toBe('.gitconfig');
  });
});

describe('exportPayload', () => {
  it('copies files and folders, exports registry keys, and reports what it skipped', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lmt-payload-'));
    const srcFile = join(dir, 'src', 'settings.json');
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(srcFile, '{"a":1}');
    const hosts = join(dir, 'hosts');
    writeFileSync(hosts, '127.0.0.1 example');
    const items = [
      item({ id: 'f1', kind: 'settings', name: 'Code settings', details: { path: srcFile } }),
      item({ id: 'r1', kind: 'settings', name: 'Reg thing', details: { registryKey: 'HKCU\\Software\\X' } }),
      item({ id: 'h1', kind: 'hosts', name: 'hosts', category: 'Network', details: {} }),
      item({ id: 'm1', kind: 'settings', name: 'Missing', details: { path: join(dir, 'nope') } }),
      item({ id: 'n1', kind: 'settings', name: 'Nothing', details: {} }),
    ];
    const p = plan(items);
    if ('cycle' in p) throw new Error('cycle');
    const dest = join(dir, 'out');
    const regCalls: string[] = [];
    const result = await exportPayload(p, items, dest, {
      hostsPath: hosts,
      regExport: async (key, file) => {
        regCalls.push(key);
        writeFileSync(file, 'REG');
      },
    });
    const copied = result.copied.map((c) => c.itemId).sort();
    expect(copied).toEqual(['f1', 'h1', 'r1']);
    expect(regCalls).toEqual(['HKCU\\Software\\X']);
    expect(readFileSync(join(dest, 'settings', 'Code settings'), 'utf8')).toBe('{"a":1}');
    expect(readFileSync(join(dest, 'hosts', 'hosts.txt'), 'utf8')).toBe('127.0.0.1 example');
    expect(result.skipped.map((s) => s.itemId).sort()).toEqual(['m1']); // n1 has no payload reference in its step, so it is not reported
  });

  it('finds the payload path in a step command', () => {
    expect(payloadRelPath("Copy-Item -LiteralPath '<bundle>\\settings\\It''s' -Destination 'C:\\x' -Recurse -Force")).toBe(
      "settings\\It's",
    );
    expect(payloadRelPath('winget install --id Foo')).toBeUndefined();
  });
});

describe('restore route', () => {
  const apps: FastifyInstance[] = [];
  afterEach(async () => {
    while (apps.length) await apps.pop()?.close();
  });

  const exec: ProcessExec = async (script) => {
    const id = /([^\\/]+)\.ps1$/.exec(script)?.[1] ?? '';
    const secret: MigrationItem = item({
      id: 's1',
      kind: 'secret',
      name: 'id_rsa',
      category: 'Secrets',
      source: ['secrets'],
      secretRef: { name: 'id_rsa', type: 'ssh-key', sourcePath: 'C:\\Users\\u\\.ssh\\id_rsa' },
    });
    return { exitCode: 0, stdout: JSON.stringify(id === 'secrets' ? [secret] : []), stderr: '', timedOut: false };
  };

  async function setup(): Promise<{ app: FastifyInstance; dir: string; seen: { payloadRoot?: string; secret?: string; secretText?: string; stepItems?: string[]; pending?: string[] }[] }> {
    const dir = mkdtempSync(join(tmpdir(), 'lmt-restore-'));
    const seen: { payloadRoot?: string; secret?: string; secretText?: string; stepItems?: string[]; pending?: string[] }[] = [];
    const app = buildServer({
      root: process.cwd(),
      logDir: join(dir, 'logs'),
      uiDir: join(dir, 'ui'),
      dataDir: join(dir, 'data'),
      exec,
      platform: detectPlatform('win32', '10.0.22631'),
      restoreRunner: async (plan, state, _opts, extras) => {
        seen.push({
          stepItems: plan.steps.map((s) => s.itemId),
          pending: plan.steps.filter((s) => state.steps[s.id] === 'pending').map((s) => s.itemId),
          ...(extras?.payloadRoot ? { payloadRoot: extras.payloadRoot } : {}),
          ...(extras?.secretPayloadPath
            ? { secret: extras.secretPayloadPath, secretText: readFileSync(extras.secretPayloadPath, 'utf8') }
            : {}),
        });
        return state;
      },
    });
    apps.push(app);
    await app.inject({ method: 'POST', url: '/api/audit', payload: {} });
    return { app, dir, seen };
  }

  it('decrypts the bundle for a real run, passes the file, and deletes it afterwards', async () => {
    const { app, dir, seen } = await setup();
    const bundle = join(dir, 'b.lmtsb');
    writeFileSync(
      bundle,
      sealBundle([{ name: 'id_rsa', type: 'ssh-key', sourcePath: 'C:\\Users\\u\\.ssh\\id_rsa', value: 'TOPSECRET' }], 'pw'),
    );
    const res = await app.inject({
      method: 'POST',
      url: '/api/restore',
      payload: { dryRun: false, allowAdmin: true, bundlePath: bundle, passphrase: 'pw', payloadPath: join(dir, 'payload') },
    });
    expect(res.statusCode).toBe(200);
    expect(seen[0]?.payloadRoot).toBe(join(dir, 'payload'));
    expect(seen[0]?.secretText).toContain('TOPSECRET');
    expect(existsSync(seen[0]?.secret ?? '')).toBe(false);
    const logs = (await app.inject({ method: 'GET', url: '/api/logs' })).body;
    expect(logs).not.toContain('TOPSECRET');
  });

  it('rejects a wrong passphrase and a missing bundle for a plan with secrets', async () => {
    const { app, dir, seen } = await setup();
    const bundle = join(dir, 'b.lmtsb');
    writeFileSync(bundle, sealBundle([], 'pw'));
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/restore',
      payload: { dryRun: false, allowAdmin: true, bundlePath: bundle, passphrase: 'nope' },
    });
    expect(wrong.statusCode).toBe(400);
    const none = await app.inject({ method: 'POST', url: '/api/restore', payload: { dryRun: false, allowAdmin: true } });
    expect(none.statusCode).toBe(409);
    expect(seen).toHaveLength(0);
  });

  it('does not decrypt anything for a dry run', async () => {
    const { app, dir, seen } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/restore',
      payload: { dryRun: true, bundlePath: join(dir, 'missing.lmtsb'), passphrase: 'pw' },
    });
    expect(res.statusCode).toBe(200);
    expect(seen[0]?.secret).toBeUndefined();
  });
  it('re-runs only the selected items and resets their earlier status', async () => {
    const { app, dir, seen } = await setup();
    const bundle = join(dir, 'b.lmtsb');
    writeFileSync(bundle, sealBundle([], 'pw'));
    const none = await app.inject({
      method: 'POST',
      url: '/api/restore',
      payload: { dryRun: true, onlyItemIds: ['no-such-item'] },
    });
    expect(none.statusCode).toBe(409);
    const res = await app.inject({
      method: 'POST',
      url: '/api/restore',
      payload: { dryRun: true, onlyItemIds: ['s1'] },
    });
    expect(res.statusCode).toBe(200);
    expect(seen[0]?.stepItems).toEqual(['s1']);
    expect(seen[0]?.pending).toEqual(['s1']);
  });
});
