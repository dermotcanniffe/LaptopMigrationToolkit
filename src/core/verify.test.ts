import { describe, expect, it } from 'vitest';
import { missingItemIds, verify } from './verify.js';
import type { RuleSet } from './classifier.js';
import type { Manifest, MigrationItem } from './types.js';

const rules: RuleSet = {
  reinstallKinds: ['package'],
  migrateKinds: ['settings'],
  skipKinds: [],
  manualKinds: ['license'],
  cachePatterns: [],
};

function item(id: string, kind: string, extra: Partial<MigrationItem> = {}): MigrationItem {
  return { id, kind, category: 'Packages', name: id, source: [], details: {}, ...extra };
}

function manifest(items: MigrationItem[]): Manifest {
  return {
    schemaVersion: 1,
    createdAt: '2025-01-01T00:00:00Z',
    sourceDevice: { name: 'a', os: 'Windows 11', osBuild: '1' },
    items,
    overrides: {},
    coverageDecisions: {},
    collectorReport: [],
  };
}

describe('verify', () => {
  const m = manifest([
    item('p1', 'package', { installedVersion: '1.0.0' }),
    item('s1', 'settings', { details: { a: 1 } }),
    item('s2', 'settings', { details: { a: 1 } }),
    item('l1', 'license'),
  ]);

  it('reports present, missing, different and lists manual items', () => {
    const target = [
      item('p1', 'package', { installedVersion: '1.0.0' }),
      item('s2', 'settings', { details: { a: 2 } }),
    ];
    const r = verify(m, target, {}, rules);
    expect(r.entries.map((e) => [e.itemId, e.status])).toEqual([
      ['p1', 'present'],
      ['s1', 'missing'],
      ['s2', 'different'],
    ]);
    expect(r.manual).toEqual([{ itemId: 'l1', name: 'l1', checked: false }]);
    expect(r.complete).toBe(false);
    expect(missingItemIds(r)).toEqual(['s1']);
  });

  it('keeps a newer ReinstallFresh version present with a note', () => {
    const r = verify(m, [item('p1', 'package', { installedVersion: '2.0.0' })], {}, rules);
    const e = r.entries.find((x) => x.itemId === 'p1');
    expect(e?.status).toBe('present');
    expect(e?.note).toContain('2.0.0');
  });

  it('is complete when all present and manual checked', () => {
    const target = [
      item('p1', 'package', { installedVersion: '1.0.0' }),
      item('s1', 'settings', { details: { a: 1 } }),
      item('s2', 'settings', { details: { a: 1 } }),
    ];
    expect(verify(m, target, { l1: true }, rules).complete).toBe(true);
    expect(verify(m, target, {}, rules).complete).toBe(false);
  });

  it('uses overrides for the effective disposition', () => {
    const o = { ...m, overrides: { s1: { disposition: 'Skip' as const } } };
    const r = verify(o, [], {}, rules);
    expect(r.entries.some((e) => e.itemId === 's1')).toBe(false);
  });
});
