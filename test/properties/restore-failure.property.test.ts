import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { newRunState, runPlan, type StepExec } from '../../src/runner/restoreEngine.js';
import type { Plan } from '../../src/core/plan.js';
import type { RestoreStep } from '../../src/core/types.js';

const idOf = (i: number): string => `step-${i}`;

/** Random DAG: step i may depend on any subset of steps 0..i-1. Each step is marked failing or not. */
const dagArb = fc
  .integer({ min: 1, max: 12 })
  .chain((n) =>
    fc.tuple(
      ...Array.from({ length: n }, (_, i) =>
        fc.record({
          deps: i === 0 ? fc.constant<number[]>([]) : fc.uniqueArray(fc.integer({ min: 0, max: i - 1 }), { maxLength: i }),
          fails: fc.boolean(),
          mode: fc.constantFrom('not-ok', 'throw'),
        }),
      ),
    ),
  );

describe('Feature: laptop-migration-toolkit, Property 21: Step statuses and failure propagation', () => {
  it('every step ends succeeded/failed/skipped; steps with a failed or skipped ancestor are skipped; others run', async () => {
    await fc.assert(
      fc.asyncProperty(dagArb, async (specs) => {
        const dir = mkdtempSync(join(tmpdir(), 'lmt-restore-failure-'));
        try {
          const steps: RestoreStep[] = specs.map((s, i) => ({
            id: idOf(i),
            itemId: idOf(i),
            dependsOn: s.deps.map(idOf),
            automated: true,
            requiresAdmin: false,
            command: `do ${idOf(i)}`,
          }));
          const plan: Plan = { steps, checklist: [] };
          const ran: string[] = [];
          const exec: StepExec = {
            describe: (st) => st.command,
            async run(st) {
              ran.push(st.id);
              const spec = specs[Number(st.id.slice('step-'.length))]!;
              if (!spec.fails) return { ok: true };
              if (spec.mode === 'throw') throw new Error('boom');
              return { ok: false, error: 'nope' };
            },
          };

          const out = await runPlan(plan, newRunState(plan), exec, {
            dryRun: false,
            statePath: join(dir, 'state.json'),
            logPath: join(dir, 'log.jsonl'),
            backupRoot: join(dir, 'backups'),
          });

          // Transitive ancestors of each step.
          const ancestors = (i: number, seen = new Set<number>()): Set<number> => {
            for (const d of specs[i]!.deps) {
              if (!seen.has(d)) {
                seen.add(d);
                ancestors(d, seen);
              }
            }
            return seen;
          };

          for (let i = 0; i < specs.length; i++) {
            const status = out.steps[idOf(i)];
            expect(['succeeded', 'failed', 'skipped']).toContain(status);
            const anc = [...ancestors(i)];
            const badAncestor = anc.some((a) => out.steps[idOf(a)] === 'failed' || out.steps[idOf(a)] === 'skipped');
            if (badAncestor) {
              expect(status).toBe('skipped');
              expect(ran).not.toContain(idOf(i));
            } else {
              expect(ran).toContain(idOf(i));
              expect(status).toBe(specs[i]!.fails ? 'failed' : 'succeeded');
            }
          }
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }),
      { numRuns: 100 },
    );
  });
});
