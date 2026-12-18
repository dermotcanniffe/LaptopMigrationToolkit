import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Plan } from '../../src/core/plan.js';
import type { RestoreStep } from '../../src/core/types.js';
import { runPlan, type RunState, type StepExec, type StepStatus } from '../../src/runner/restoreEngine.js';

const tmp = mkdtempSync(join(tmpdir(), 'resume-prop-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const STATUSES: StepStatus[] = ['pending', 'succeeded', 'failed', 'skipped'];

type Scenario = {
  plan: Plan;
  initial: Record<string, StepStatus>;
  failing: Set<string>;
};

// Acyclic plan in order: step i depends on a random subset of earlier steps.
const scenarioArb: fc.Arbitrary<Scenario> = fc.integer({ min: 0, max: 12 }).chain((n) =>
  fc
    .tuple(
      fc.array(fc.array(fc.nat(), { maxLength: 3 }), { minLength: n, maxLength: n }),
      fc.array(fc.constantFrom(...STATUSES), { minLength: n, maxLength: n }),
      fc.array(fc.boolean(), { minLength: n, maxLength: n }),
    )
    .map(([picks, statuses, fails]) => {
      const steps: RestoreStep[] = picks.map((p, i) => ({
        id: `s${i}`,
        itemId: `item-${i}`,
        dependsOn: i === 0 ? [] : [...new Set(p.map((x) => `s${x % i}`))],
        automated: true,
        requiresAdmin: false,
        command: `cmd-${i}`,
      }));
      const initial: Record<string, StepStatus> = {};
      const failing = new Set<string>();
      steps.forEach((s, i) => {
        initial[s.id] = statuses[i] as StepStatus;
        if (fails[i]) failing.add(s.id);
      });
      return { plan: { steps, checklist: [] }, initial, failing };
    }),
);

function fakeExec(failing: Set<string>, calls: string[]): StepExec {
  return {
    describe: (s) => `do ${s.command}`,
    run: (s) => {
      calls.push(s.id);
      return Promise.resolve(failing.has(s.id) ? { ok: false, error: 'boom' } : { ok: true, output: 'ok' });
    },
  };
}

function paths(name: string): { statePath: string; logPath: string; backupRoot: string } {
  const dir = mkdtempSync(join(tmp, `${name}-`));
  return { statePath: join(dir, 'state.json'), logPath: join(dir, 'log.jsonl'), backupRoot: join(dir, 'backups') };
}

/** Reference model: which steps a run executes, and the statuses it leaves. */
function expectedRun(plan: Plan, initial: Record<string, StepStatus>, failing: Set<string>) {
  const status = { ...initial };
  const executed: string[] = [];
  for (const s of plan.steps) {
    if (status[s.id] === 'succeeded') continue;
    if (s.dependsOn.some((d) => status[d] !== 'succeeded')) {
      status[s.id] = 'skipped';
      continue;
    }
    executed.push(s.id);
    status[s.id] = failing.has(s.id) ? 'failed' : 'succeeded';
  }
  return { executed, status };
}

describe('Feature: laptop-migration-toolkit, Property 22: Resume skips succeeded steps', () => {
  it('executes only steps not recorded as succeeded, from any partial run state', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async ({ plan, initial, failing }) => {
        const calls: string[] = [];
        const state: RunState = { steps: { ...initial }, log: [] };
        const result = await runPlan(plan, state, fakeExec(failing, calls), { dryRun: false, ...paths('partial') });
        const exp = expectedRun(plan, initial, failing);

        expect(calls).toEqual(exp.executed);
        for (const id of calls) expect(initial[id]).not.toBe('succeeded');
        expect(result.steps).toEqual(exp.status);
        // Previously succeeded steps stay succeeded.
        for (const s of plan.steps) if (initial[s.id] === 'succeeded') expect(result.steps[s.id]).toBe('succeeded');
      }),
      { numRuns: 150 },
    );
  });

  it('makes zero executor calls when every step already succeeded', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, fc.boolean(), async ({ plan, failing }, dryRun) => {
        const calls: string[] = [];
        const steps = Object.fromEntries(plan.steps.map((s) => [s.id, 'succeeded' as const]));
        const result = await runPlan(plan, { steps, log: [] }, fakeExec(failing, calls), { dryRun, ...paths('done') });
        expect(calls).toEqual([]);
        expect(result.steps).toEqual(steps);
      }),
      { numRuns: 100 },
    );
  });

  it('a rerun after a completed run executes only the steps that did not succeed', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async ({ plan, failing }) => {
        const p = paths('rerun');
        const first = await runPlan(plan, { steps: {}, log: [] }, fakeExec(failing, []), { dryRun: false, ...p });
        const calls: string[] = [];
        await runPlan(plan, first, fakeExec(new Set(), calls), { dryRun: false, ...p });
        const notDone = plan.steps.filter((s) => first.steps[s.id] !== 'succeeded').map((s) => s.id);
        // Everything that did not succeed is retried (deps may now succeed too), nothing else.
        for (const id of calls) expect(notDone).toContain(id);
        for (const s of plan.steps) {
          if (first.steps[s.id] === 'succeeded') expect(calls).not.toContain(s.id);
        }
      }),
      { numRuns: 100 },
    );
  });
});
