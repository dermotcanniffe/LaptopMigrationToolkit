import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classify, effective, resetOverride, setOverride, type RuleSet } from '../../src/core/classifier.js';
import type { OverrideMap } from '../../src/core/types.js';
import { migrationItemArb, overrideArb } from '../arbitraries/index.js';

// Feature: laptop-migration-toolkit, Property 9: Overrides take precedence and can be reset
// **Validates: Requirements 3.3, 3.8**

const kind = fc.constantFrom('winget', 'chocolatey', 'registry', 'cache', 'file', 'unknown');
const rulesArb: fc.Arbitrary<RuleSet> = fc.record({
  reinstallKinds: fc.subarray(['winget', 'chocolatey']),
  migrateKinds: fc.subarray(['file', 'registry']),
  skipKinds: fc.subarray(['cache']),
  manualKinds: fc.subarray(['unknown']),
  cachePatterns: fc.subarray(['cache', 'temp']),
});

const scenarioArb = fc.record({
  items: fc.uniqueArray(
    fc.tuple(migrationItemArb, kind).map(([i, k]) => ({ ...i, kind: k })),
    { minLength: 1, maxLength: 6, selector: (i) => i.id },
  ),
  rules: rulesArb,
  overrideSeeds: fc.array(overrideArb, { minLength: 6, maxLength: 6 }),
  overridden: fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }),
});

describe('Property 9: Overrides take precedence and can be reset', () => {
  it('effective equals the Override when set, and returns to the proposal after reset', () => {
    fc.assert(
      fc.property(scenarioArb, ({ items, rules, overrideSeeds, overridden }) => {
        const proposals = classify(items, rules);
        let overrides: OverrideMap = {};
        items.forEach((item, i) => {
          if (overridden[i]) overrides = setOverride(overrides, item.id, overrideSeeds[i]!);
        });

        items.forEach((item, i) => {
          const expected = overridden[i] ? overrideSeeds[i]!.disposition : proposals[i]!.disposition;
          expect(effective(item, proposals[i]!, overrides)).toBe(expected);
        });

        let reset = overrides;
        items.forEach((item, i) => {
          if (!overridden[i]) return;
          const before = reset;
          reset = resetOverride(reset, item.id);
          expect(effective(item, proposals[i]!, reset)).toBe(proposals[i]!.disposition);
          // The input map is not mutated.
          expect(effective(item, proposals[i]!, before)).toBe(overrideSeeds[i]!.disposition);
        });

        items.forEach((item, i) => {
          expect(effective(item, proposals[i]!, reset)).toBe(proposals[i]!.disposition);
        });
        expect(Object.keys(reset)).toHaveLength(0);
      }),
      { numRuns: 200 },
    );
  });
});
