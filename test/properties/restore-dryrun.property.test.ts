import { mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Plan } from '../../src/core/plan.js';
import type { RestoreStep } from '../../src/core/types.js';
import { newRunState, runPlan, type StepExec } from '../../src/runner/restoreEngine.js';

// Feature: laptop-migration-toolkit, Property 20: Dry run changes nothing
// **Validates: Requirements 10.6**

const planArb: fc.Arbitrary<Plan> = fc
  .array(
    fc.record({
      deps: fc.array(fc.nat(), { maxLength: 4 }),
      requiresAdmin: fc.boolean(),
      automated: fc.boolean(),
      command: fc.string({ maxLength: 20 }),
    }),
    { maxLength: 15 },
  )
  .map((rows) => ({
    steps: rows.map(
      (r, i): RestoreStep => ({
        id: `step-${i}`,
        itemId: `item-${i}`,
        // only earlier steps: keeps the graph acyclic
        dependsOn: i === 0 ? [] : [...new Set(r.deps.map((d) => `step-${d % i}`))],
        automated: r.automated,
        requiresAdmin: r.requiresAdmin,
        command: r.command,
      }),
    ),
    checklist: [],
  }));

describe('Property 20: Dry run changes nothing', () => {
  it('describes every step and makes zero run calls', async () => {
    await fc.assert(
      fc.asyncProperty(planArb, async (plan) => {
        const dir = mkdtempSync(join(tmpdir(), 'dryrun-'));
        try {
          const described: string[] = [];
          let runs = 0;
          let targetCalls = 0;
          const exec: StepExec = {
            describe: (s) => {
              described.push(s.id);
              return `would run ${s.id}`;
            },
            run: () => {
              runs++;
              return Promise.resolve({ ok: true });
            },
            overwriteTargets: () => {
              targetCalls++;
              return [];
            },
          };
          const state = newRunState(plan);
          const statePath = join(dir, 'state', 'state.json');
          const backupRoot = join(dir, 'backups');
          const out = await runPlan(plan, state, exec, {
            dryRun: true,
            statePath,
            logPath: join(dir, 'log', 'run.log'),
            backupRoot,
          });
          expect(runs).toBe(0);
          expect(targetCalls).toBe(0);
          expect([...described].sort()).toEqual(plan.steps.map((s) => s.id).sort());
          for (const s of plan.steps) {
            expect(out.log.some((e) => e.stepId === s.id && e.outcome === 'dry-run')).toBe(true);
            expect(out.steps[s.id]).toBe('pending');
          }
          expect(existsSync(statePath)).toBe(false);
          expect(existsSync(backupRoot) ? readdirSync(backupRoot) : []).toEqual([]);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }),
      { numRuns: 100 },
    );
  });
});
