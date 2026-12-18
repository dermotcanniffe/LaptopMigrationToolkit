import { describe, expect, it } from 'vitest';
import {
  applyVersionPolicies,
  compareVersions,
  flag,
  resolveVersionPolicy,
  type MigrationItem,
  type RestoreStep,
} from '../src/core/index.js';

const now = new Date('2025-01-01T00:00:00Z');

function item(p: Partial<MigrationItem>): MigrationItem {
  return {
    id: 'a',
    kind: 'package',
    category: 'Packages',
    name: 'A',
    source: ['winget'],
    details: {},
    ...p,
  };
}

const kinds = (i: MigrationItem) => flag([i], now).map((f) => f.kind);

describe('compareVersions', () => {
  it('compares numerically and tolerates prefixes and length', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareVersions('v2.0', '2.0.0')).toBe(0);
    expect(compareVersions('1.0.0-beta', '1.0.0')).toBeLessThan(0);
    expect(compareVersions('abc', '1.0')).toBeUndefined();
  });
});

describe('flag', () => {
  it('flags newer available version only when greater', () => {
    expect(kinds(item({ installedVersion: '1.2.0', availableVersion: '1.10.0' }))).toEqual(['newerVersion']);
    expect(kinds(item({ installedVersion: '1.2.0', availableVersion: '1.2' }))).toEqual([]);
    expect(kinds(item({ installedVersion: '2.0', availableVersion: '1.0' }))).toEqual([]);
  });

  it('flags multiple sources', () => {
    expect(kinds(item({ source: ['winget', 'choco'] }))).toEqual(['multiSource']);
  });

  it('flags unused only when more than 180 days', () => {
    expect(kinds(item({ lastLaunched: '2024-07-04T00:00:00Z' }))).toEqual(['unused']); // 181 days
    expect(kinds(item({ lastLaunched: '2024-07-05T00:00:00Z' }))).toEqual([]); // exactly 180 days
    expect(kinds(item({ lastLaunched: 'not a date' }))).toEqual([]);
  });
});

describe('version policy', () => {
  it('defaults to latest and preserves user policy', () => {
    expect(resolveVersionPolicy('a', {})).toBe('latest');
    expect(resolveVersionPolicy('a', { a: { disposition: 'ReinstallFresh', versionPolicy: 'same' } })).toBe('same');
    const step: RestoreStep = {
      id: 's', itemId: 'a', dependsOn: [], automated: true, requiresAdmin: false, command: 'x',
    };
    const out = applyVersionPolicies([step, { ...step, id: 't', itemId: 'b', versionPolicy: 'skip' }], {
      a: { disposition: 'ReinstallFresh', versionPolicy: 'same' },
    });
    expect(out.map((s) => s.versionPolicy)).toEqual(['same', 'skip']);
    expect(applyVersionPolicies([step], {})[0]?.versionPolicy).toBe('latest');
  });
});
