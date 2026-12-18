import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { runCollectors } from '../../src/runner/index.js';
import type { CollectorDef, ProcessExec } from '../../src/runner/index.js';
import type { MigrationItem } from '../../src/core/types.js';
import { categoryArb, migrationItemArb } from '../arbitraries/index.js';

// Feature: laptop-migration-toolkit, Property 6: Collector runner selection and isolation
// **Validates: Requirements 1.1, 1.7, 1.10**

type Failure = 'exit' | 'timeout' | 'throw' | 'badjson';

interface Plan {
  def: CollectorDef;
  selected: boolean;
  failure: Failure | undefined;
  items: MigrationItem[];
}

const failureArb = fc.option(fc.constantFrom<Failure>('exit', 'timeout', 'throw', 'badjson'), {
  nil: undefined,
});

const planArb = fc
  .uniqueArray(fc.stringMatching(/^[a-z][a-z0-9-]{0,10}$/), { minLength: 0, maxLength: 8 })
  .chain((ids) =>
    fc.tuple(
      ...ids.map((id) =>
        fc.record({
          def: fc.record({
            id: fc.constant(id),
            category: categoryArb,
            script: fc.constant(`${id}.ps1`),
            requiresAdmin: fc.constant(false),
          }),
          selected: fc.boolean(),
          failure: failureArb,
          items: fc.array(migrationItemArb, { maxLength: 4 }),
        }),
      ),
    ),
  ) as unknown as fc.Arbitrary<Plan[]>;

describe('Property 6: Collector runner selection and isolation', () => {
  it('runs exactly the selected Collectors, keeps healthy items, records failures', async () => {
    await fc.assert(
      fc.asyncProperty(planArb, async (plans) => {
        const byScript = new Map(plans.map((p) => [p.def.script, p]));
        const executed: string[] = [];
        const exec: ProcessExec = async (script) => {
          executed.push(script);
          const p = byScript.get(script);
          if (!p) throw new Error(`unexpected script ${script}`);
          switch (p.failure) {
            case 'exit':
              return { exitCode: 1, stdout: '', stderr: 'boom', timedOut: false };
            case 'timeout':
              return { exitCode: null, stdout: '', stderr: '', timedOut: true };
            case 'throw':
              throw new Error('spawn failed');
            case 'badjson':
              return { exitCode: 0, stdout: '{not json', stderr: '', timedOut: false };
            default:
              return { exitCode: 0, stdout: JSON.stringify(p.items), stderr: '', timedOut: false };
          }
        };

        const defs = plans.map((p) => p.def);
        const enabled = plans.filter((p) => p.selected).map((p) => p.def.id);
        const results = await runCollectors(defs, enabled, exec);

        const expected = plans.filter((p) => p.selected);
        // Exactly the selected Collectors ran, once each, and none other.
        expect(executed).toEqual(expected.map((p) => p.def.script));
        expect(results.map((r) => r.id)).toEqual(expected.map((p) => p.def.id));

        for (const [i, p] of expected.entries()) {
          const r = results[i]!;
          if (p.failure === undefined) {
            expect(r.status).toBe('ok');
            expect(r.items).toEqual(JSON.parse(JSON.stringify(p.items)));
          } else {
            expect(r.status).toBe('failed');
            expect(typeof r.error).toBe('string');
            expect(r.error?.length ?? 0).toBeGreaterThan(0);
            expect(r.items).toEqual([]);
          }
        }
      }),
      { numRuns: 150 },
    );
  });
});
