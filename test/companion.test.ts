import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { MigrationItem } from '../src/core/types.js';
import type { ProcessExec } from '../src/runner/process.js';
import { buildServer } from '../src/server/index.js';
import { detectPlatform } from '../src/server/platform.js';

const periph = (id: string, name: string, vendorId: string, productId: string): MigrationItem => ({
  id,
  kind: 'peripheral',
  category: 'Peripherals',
  name,
  source: ['pnp'],
  details: { bus: 'usb', instanceId: `USB\\VID_${vendorId}&PID_${productId}\\${id}`, vendorId, productId, connected: true },
});

const PERIPHERALS = [
  periph('p1', 'Logitech Keyboard', '046d', 'c33a'),
  periph('p2', 'Logitech Mouse', '046d', 'c077'),
  periph('p3', 'SpaceMouse Pro', '256f', 'c62b'),
  periph('p4', 'Integrated Camera', '046d', '0825'),
  periph('p5', 'Unknown Gadget', 'ffff', '0001'),
];

const exec: ProcessExec = async (script) => {
  const id = /([^\\/]+)\.ps1$/.exec(script)?.[1] ?? '';
  return { exitCode: 0, stdout: JSON.stringify(id === 'peripherals' ? PERIPHERALS : []), stderr: '', timedOut: false };
};

const apps: FastifyInstance[] = [];
afterEach(async () => {
  while (apps.length) await apps.pop()?.close();
});

describe('companion items for Personal Peripherals (Requirement 8.5)', () => {
  it('adds each catalog entry\'s software and settings once, and none for Internal or unknown devices', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lmt-companion-'));
    const app = buildServer({
      root: process.cwd(),
      logDir: join(dir, 'logs'),
      uiDir: join(dir, 'ui'),
      dataDir: join(dir, 'data'),
      exec,
      platform: detectPlatform('win32', '10.0.22631'),
    });
    apps.push(app);
    const audit = await app.inject({ method: 'POST', url: '/api/audit', payload: {} });
    expect(audit.statusCode).toBe(200);
    const inv = (await app.inject({ method: 'GET', url: '/api/inventory' })).json() as {
      items: { item: MigrationItem }[];
    };
    const ids = inv.items.map((r) => r.item.id);
    expect(new Set(ids).size).toBe(ids.length);
    const companions = inv.items.map((r) => r.item).filter((i) => i.source.includes('peripheral-catalog'));
    const names = companions.map((i) => i.name).sort();
    expect(names).toEqual(
      [
        '3Dconnexion SpaceMouse settings',
        '3Dconnexion 3DxWare',
        'Logitech Options+',
        'Logitech keyboards and mice settings',
        'Logitech keyboards and mice settings',
      ].sort(),
    );
    const settings = companions.find((i) => i.name.startsWith('3Dconnexion SpaceMouse'));
    const driver = companions.find((i) => i.name === '3Dconnexion 3DxWare');
    expect(settings?.dependsOn).toEqual([driver?.id]);
  });
});
