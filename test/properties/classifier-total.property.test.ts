import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { classify, loadRules, type RuleSet } from '../../src/core/classifier.js';
import { DISPOSITIONS } from '../../src/core/types.js';
import { migrationItemArb } from '../arbitraries/index.js';

const kindList = fc.array(fc.stringMatching(/^[A-Za-z0-9._-]{1,12}$/), { maxLength: 6 });
const randomRulesArb: fc.Arbitrary<RuleSet> = fc.record({
  reinstallKinds: kindList,
  migrateKinds: kindList,
  skipKinds: kindList,
  manualKinds: kindList,
  cachePatterns: fc.array(fc.string({ maxLength: 8 }), { maxLength: 4 }),
});
const catalogRules = loadRules('catalog/rules.yaml');
const rulesArb = fc.oneof(fc.constant(catalogRules), randomRulesArb);
const itemsArb = fc.uniqueArray(migrationItemArb, { maxLength: 12, selector: (i) => i.id });

describe('Classifier properties', () => {
  // Feature: laptop-migration-toolkit, Property 7: Classifier is total and deterministic
  // **Validates: Requirements 3.1, 3.2**
  it('Feature: laptop-migration-toolkit, Property 7: Classifier is total and deterministic', () => {
    fc.assert(
      fc.property(itemsArb, rulesArb, (items, rules) => {
        const first = classify(items, rules);
        expect(first).toHaveLength(items.length);
        items.forEach((item, idx) => {
          const matches = first.filter((p) => p.itemId === item.id);
          expect(matches).toHaveLength(1);
          expect(first[idx]?.itemId).toBe(item.id);
          expect(DISPOSITIONS).toContain(matches[0]?.disposition);
          expect(matches[0]?.rationale.trim()).not.toBe('');
        });
        expect(classify(items, rules)).toEqual(first);
      }),
      { numRuns: 200 },
    );
  });
});
