import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classify, effective } from '../../src/core/classifier.js';
import { applyVersionPolicies } from '../../src/core/flags.js';
import { buildPlan, DEFAULT_PLAN_RULES } from '../../src/core/plan.js';
import type { Manifest, OverrideMap, RestoreStep } from '../../src/core/types.js';
import { manifestArb, migrationItemArb, restoreStepArb, versionPolicyArb } from '../arbitraries/index.js';

// Feature: laptop-migration-toolkit, Property 11: Default version policy is latest
// **Validates: Requirements 4.5**

/** Expected policy per ReinstallFresh item id, derived independently from the plan. */
function reinstallIds(m: Manifest): Set<string> {
  const proposals = classify(m.items, DEFAULT_PLAN_RULES);
  const ids = new Set<string>();
  m.items.forEach((item, i) => {
    if (effective(item, proposals[i]!, m.overrides) === 'ReinstallFresh') ids.add(item.id);
  });
  return ids;
}

// Manifests whose overrides target real items, so ReinstallFresh steps and user policies occur.
const targetedManifestArb = fc
  .record({
    base: manifestArb,
    items: fc.uniqueArray(migrationItemArb, { minLength: 1, maxLength: 6, selector: (i) => i.id }),
    policies: fc.array(fc.option(versionPolicyArb, { nil: undefined }), { minLength: 6, maxLength: 6 }),
  })
  .map(({ base, items, policies }): Manifest => {
    const overrides: OverrideMap = {};
    items.forEach((item, i) => {
      const policy = policies[i];
      overrides[item.id] = {
        disposition: 'ReinstallFresh',
        ...(policy === undefined ? {} : { versionPolicy: policy }),
      };
    });
    return { ...base, items, overrides, coverageDecisions: {} };
  });

describe('Property 11: Default version policy is latest', () => {
  it('buildPlan gives every ReinstallFresh step latest unless the user set a policy, which is kept', () => {
    fc.assert(
      fc.property(fc.oneof(targetedManifestArb, manifestArb), (m) => {
        const result = buildPlan(m);
        if ('cycle' in result) return; // cyclic dependencies produce no plan
        const reinstall = reinstallIds(m);
        for (const step of result.steps) {
          if (!reinstall.has(step.itemId)) continue;
          const userPolicy = m.overrides[step.itemId]?.versionPolicy;
          expect(step.versionPolicy).toBe(userPolicy ?? 'latest');
        }
      }),
      { numRuns: 200 },
    );
  });

  it('applyVersionPolicies defaults unset policies to latest and preserves set ones', () => {
    fc.assert(
      fc.property(
        fc.array(restoreStepArb, { maxLength: 8 }),
        fc.dictionary(fc.string({ maxLength: 4 }), fc.record({ disposition: fc.constant('ReinstallFresh' as const), versionPolicy: versionPolicyArb })),
        (steps: RestoreStep[], overrides: OverrideMap) => {
          const out = applyVersionPolicies(steps, overrides);
          expect(out).toHaveLength(steps.length);
          out.forEach((s, i) => {
            const input = steps[i]!;
            const expected = input.versionPolicy ?? overrides[input.itemId]?.versionPolicy ?? 'latest';
            expect(s.versionPolicy).toBe(expected);
          });
          const noPolicy = applyVersionPolicies(
            steps.map((s) => {
              const rest = { ...s };
              delete rest.versionPolicy;
              return rest;
            }),
            {},
          );
          expect(noPolicy.every((s) => s.versionPolicy === 'latest')).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });
});
