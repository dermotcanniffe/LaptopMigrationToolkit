import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classify, effective } from '../../src/core/classifier.js';
import { buildPlan, DEFAULT_PLAN_RULES } from '../../src/core/plan.js';
import type { Manifest } from '../../src/core/types.js';
import { manifestArb, migrationItemArb, overrideArb } from '../arbitraries/index.js';

// Feature: laptop-migration-toolkit, Property 18: Plan contents match Dispositions
// **Validates: Requirements 10.1, 10.3, 10.4**

const kindArb = fc.constantFrom(
  ...DEFAULT_PLAN_RULES.reinstallKinds,
  ...DEFAULT_PLAN_RULES.migrateKinds,
  ...DEFAULT_PLAN_RULES.skipKinds,
  ...DEFAULT_PLAN_RULES.manualKinds,
  'unknown-kind',
);

const scenarioArb = manifestArb.chain((base) =>
  fc
    .tuple(
      fc.uniqueArray(
        fc.tuple(migrationItemArb, kindArb).map(([i, k]) => {
          // No explicit dependencies, so the plan cannot contain a cycle.
          const rest = { ...i };
          delete rest.dependsOn;
          return { ...rest, kind: k };
        }),
        { maxLength: 8, selector: (i) => i.id },
      ),
      fc.array(overrideArb, { minLength: 8, maxLength: 8 }),
      fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }),
    )
    .map(([items, seeds, picked]): Manifest => {
      const overrides: Manifest['overrides'] = {};
      items.forEach((item, i) => {
        const seed = seeds[i];
        if (picked[i] && seed) overrides[item.id] = seed;
      });
      return { ...base, items, overrides, coverageDecisions: {} };
    }),
);

describe('Property 18: Plan contents match Dispositions', () => {
  it('steps cover exactly Migrate/ReinstallFresh items, Skip has none, Manual has one non-empty checklist entry', () => {
    fc.assert(
      fc.property(scenarioArb, (m) => {
        const result = buildPlan(m);
        fc.pre(!('cycle' in result));
        if ('cycle' in result) return;

        const proposals = classify(m.items, DEFAULT_PLAN_RULES);
        const byDisposition = { stepped: new Set<string>(), skip: new Set<string>(), manual: [] as string[] };
        m.items.forEach((item, i) => {
          const d = effective(item, proposals[i]!, m.overrides);
          if (d === 'Migrate' || d === 'ReinstallFresh') byDisposition.stepped.add(item.id);
          else if (d === 'Skip') byDisposition.skip.add(item.id);
          else byDisposition.manual.push(item.id);
        });

        const stepItemIds = result.steps.map((s) => s.itemId);
        expect(new Set(stepItemIds)).toEqual(byDisposition.stepped);
        expect(stepItemIds.length).toBe(byDisposition.stepped.size);
        for (const id of byDisposition.skip) {
          expect(stepItemIds).not.toContain(id);
          expect(result.checklist.some((c) => c.itemId === id)).toBe(false);
        }
        for (const id of byDisposition.manual) {
          const entries = result.checklist.filter((c) => c.itemId === id);
          expect(entries).toHaveLength(1);
          expect(entries[0]!.instructions.trim()).not.toBe('');
        }
        expect(result.checklist).toHaveLength(byDisposition.manual.length);
      }),
      { numRuns: 200 },
    );
  });
});
