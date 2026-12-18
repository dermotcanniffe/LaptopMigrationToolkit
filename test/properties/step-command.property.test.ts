import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildPlan } from '../../src/core/plan.js';
import type { Manifest } from '../../src/core/types.js';
import { manifestArb, migrationItemArb } from '../arbitraries/index.js';

// Feature: laptop-migration-toolkit, Property 26: Every step shows its command
// **Validates: Requirements 13.5**

const KINDS = [
  'package', 'application', 'store-app', 'vscode-extension', 'npm-global', 'pip-global',
  'settings', 'windows-setting', 'env-var', 'font', 'default-app', 'startup', 'scheduled-task',
  'mapped-drive', 'wifi', 'network', 'proxy', 'vpn', 'hosts', 'secret', 'repo', 'folder', 'file',
  'cache', 'peripheral', 'unknown',
];

const manifestWithCopiesArb: fc.Arbitrary<Manifest> = fc
  .tuple(
    manifestArb,
    fc.array(
      fc.tuple(migrationItemArb, fc.constantFrom(...KINDS)).map(([i, kind]) => ({ ...i, kind })),
      { maxLength: 8 },
    ),
    fc.dictionary(fc.string({ maxLength: 20 }), fc.constantFrom('Migrate', 'Skip'), { maxKeys: 4 }),
  )
  .map(([m, items, decisions]) => {
    const seen = new Set<string>();
    const unique = items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
    return {
      ...m,
      items: unique,
      coverageDecisions: { ...m.coverageDecisions, ...decisions } as Manifest['coverageDecisions'],
    };
  });

describe('Property 26: Every step shows its command', () => {
  it('every RestoreStep has a non-empty, non-whitespace command', () => {
    fc.assert(
      fc.property(manifestWithCopiesArb, (m) => {
        const plan = buildPlan(m);
        if ('cycle' in plan) return; // no plan, no steps to inspect
        for (const step of plan.steps) {
          expect(typeof step.command).toBe('string');
          expect(step.command.trim().length).toBeGreaterThan(0);
        }
        const migrated = Object.keys(m.coverageDecisions).filter((p) => m.coverageDecisions[p] === 'Migrate');
        for (const p of migrated) {
          const copy = plan.steps.find((s) => s.id === `step:copy:${p}`);
          expect(copy).toBeDefined();
          expect(copy?.command.trim().length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 200 },
    );
  });
});
