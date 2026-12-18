import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  missingItemIds,
  verify,
  type Manifest,
  type MigrationItem,
  type RuleSet,
} from '../../src/core/index.js';

// Feature: laptop-migration-toolkit, Property 25: Verifier report
// **Validates: Requirements 11.2, 11.3, 11.5, 11.6**

const rules: RuleSet = {
  reinstallKinds: ['package'],
  migrateKinds: ['settings'],
  skipKinds: ['junk'],
  manualKinds: ['license'],
  cachePatterns: [],
};

type Kind = 'package' | 'settings' | 'license' | 'junk';
type TargetState = 'absent' | 'same' | 'changed' | 'newer' | 'older';

interface Spec {
  kind: Kind;
  state: TargetState;
  checked: boolean;
  major: number;
  detail: string;
}

const specArb: fc.Arbitrary<Spec> = fc.record({
  kind: fc.constantFrom<Kind>('package', 'settings', 'license', 'junk'),
  state: fc.constantFrom<TargetState>('absent', 'same', 'changed', 'newer', 'older'),
  checked: fc.boolean(),
  major: fc.integer({ min: 1, max: 50 }),
  detail: fc.string({ maxLength: 8 }),
});

const specsArb = fc.array(specArb, { maxLength: 15 });

function build(specs: Spec[]) {
  const items: MigrationItem[] = [];
  const target: MigrationItem[] = [];
  const checklist: Record<string, boolean> = {};
  const expected = new Map<string, 'missing' | 'different' | 'present'>();
  let manualAllChecked = true;

  specs.forEach((s, i) => {
    const id = `item-${i}`;
    const base: MigrationItem = {
      id,
      kind: s.kind,
      category: 'Packages',
      name: id,
      source: [],
      details: { value: s.detail },
    };
    if (s.kind === 'package') base.installedVersion = `${s.major}.0.0`;
    items.push(base);

    if (s.kind === 'license') {
      checklist[id] = s.checked;
      if (!s.checked) manualAllChecked = false;
      return;
    }
    if (s.kind === 'junk') return;

    if (s.state === 'absent') {
      expected.set(id, 'missing');
      return;
    }
    const copy: MigrationItem = { ...base, details: { ...base.details } };
    if (s.kind === 'package') {
      if (s.state === 'newer') copy.installedVersion = `${s.major + 1}.0.0`;
      if (s.state === 'older') copy.installedVersion = `${s.major - 1}.0.0`;
      expected.set(id, s.state === 'older' ? 'different' : 'present');
    } else {
      if (s.state === 'changed') copy.details = { value: s.detail, extra: 'changed' };
      expected.set(id, s.state === 'changed' ? 'different' : 'present');
    }
    target.push(copy);
  });

  const manifest: Manifest = {
    schemaVersion: 1,
    createdAt: '2025-01-01T00:00:00Z',
    sourceDevice: { name: 'src', os: 'Windows 11', osBuild: '1' },
    items,
    overrides: {},
    coverageDecisions: {},
    collectorReport: [],
  };
  return { manifest, target, checklist, expected, manualAllChecked };
}

describe('Feature: laptop-migration-toolkit, Property 25: Verifier report', () => {
  it('classifies each Migrate/ReinstallFresh item, decides completeness, and selects exactly the missing items', () => {
    fc.assert(
      fc.property(specsArb, (specs) => {
        const { manifest, target, checklist, expected, manualAllChecked } = build(specs);
        const report = verify(manifest, target, checklist, rules);

        expect(report.entries.length).toBe(expected.size);
        for (const entry of report.entries) {
          expect(entry.status).toBe(expected.get(entry.itemId));
        }

        const allPresent = [...expected.values()].every((s) => s === 'present');
        expect(report.complete).toBe(allPresent && manualAllChecked);

        const missing = [...expected.entries()].filter(([, s]) => s === 'missing').map(([id]) => id);
        expect([...missingItemIds(report)].sort()).toEqual(missing.sort());
      }),
      { numRuns: 200 },
    );
  });
});
