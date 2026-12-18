import { describe, expect, it } from 'vitest';
import { buildPlan } from './plan.js';
import type { Manifest, MigrationItem } from './types.js';

const item = (o: Partial<MigrationItem> & { id: string; kind: string }): MigrationItem => ({
  category: 'Packages',
  name: o.id,
  source: [],
  details: {},
  ...o,
});

const manifest = (items: MigrationItem[], extra: Partial<Manifest> = {}): Manifest => ({
  schemaVersion: 1,
  createdAt: '2025-01-01T00:00:00Z',
  sourceDevice: { name: 'a', os: 'Windows 11', osBuild: '1' },
  items,
  overrides: {},
  coverageDecisions: {},
  collectorReport: [],
  ...extra,
});

describe('buildPlan', () => {
  it('orders dependencies first and sets commands and default policy', () => {
    const r = buildPlan(
      manifest([
        item({ id: 'a-ext', kind: 'vscode-extension', name: 'ms.python' }),
        item({ id: 'z-code', kind: 'application', name: 'Visual Studio Code', source: ['winget'] }),
        item({ id: 'n', kind: 'npm-global', name: 'typescript' }),
        item({ id: 'node', kind: 'package', name: 'nodejs', source: ['choco'] }),
      ]),
    );
    if ('cycle' in r) throw new Error('unexpected cycle');
    const ids = r.steps.map((s) => s.itemId);
    expect(ids.indexOf('z-code')).toBeLessThan(ids.indexOf('a-ext'));
    expect(ids.indexOf('node')).toBeLessThan(ids.indexOf('n'));
    expect(r.steps.every((s) => s.command !== '' && s.versionPolicy === 'latest')).toBe(true);
    expect(r.steps.find((s) => s.itemId === 'a-ext')?.command).toBe('code --install-extension ms.python');
    expect(r.steps.find((s) => s.itemId === 'node')?.command).toBe('choco install nodejs -y');
  });

  it('skips Skip items, checklists Manual items, honours overrides and coverage copies', () => {
    const r = buildPlan(
      manifest(
        [
          item({ id: 'c', kind: 'cache' }),
          item({ id: 'p', kind: 'peripheral' }),
          item({ id: 'w', kind: 'wifi', name: 'Home' }),
          item({ id: 'k', kind: 'package', name: 'x', source: ['winget'] }),
        ],
        {
          overrides: { k: { disposition: 'Skip' } },
          coverageDecisions: { 'C:\\Docs': 'Migrate', 'C:\\Old': 'Skip' },
        },
      ),
    );
    if ('cycle' in r) throw new Error('unexpected cycle');
    expect(r.steps.map((s) => s.itemId).sort()).toEqual(['folder:C:\\Docs', 'w']);
    expect(r.steps.find((s) => s.itemId === 'w')?.command).toContain('netsh wlan add profile');
    expect(r.checklist).toHaveLength(1);
    expect(r.checklist[0]?.instructions).not.toBe('');
  });

  it('reports cycle members and no plan', () => {
    const r = buildPlan(
      manifest([
        item({ id: 'a', kind: 'package', dependsOn: ['b'] }),
        item({ id: 'b', kind: 'package', dependsOn: ['a'] }),
        item({ id: 'c', kind: 'package', dependsOn: ['a'] }),
        item({ id: 'd', kind: 'package' }),
      ]),
    );
    expect(r).toEqual({ cycle: ['a', 'b'] });
  });
});
