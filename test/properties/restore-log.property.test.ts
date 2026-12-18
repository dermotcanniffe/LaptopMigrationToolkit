import { describe, it } from 'vitest';
import fc from 'fast-check';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPlan, newRunState, type LogEntry, type StepExec } from '../../src/runner/restoreEngine.js';
import type { Plan } from '../../src/core/plan.js';
import type { RestoreStep } from '../../src/core/types.js';

type Behaviour = 'ok' | 'fail' | 'throw';

const stepSpecArb = fc.record({
  behaviour: fc.constantFrom<Behaviour>('ok', 'ok', 'fail', 'throw'),
  requiresAdmin: fc.boolean(),
  adminApproved: fc.boolean(),
  priorSucceeded: fc.boolean(),
  deps: fc.array(fc.nat(), { maxLength: 3 }),
});

const scenarioArb = fc.record({
  specs: fc.array(stepSpecArb, { minLength: 0, maxLength: 12 }),
  pauseAfter: fc.option(fc.integer({ min: 1, max: 12 }), { nil: undefined }),
});

describe('Property 24: One log entry per executed step', () => {
  it('Feature: laptop-migration-toolkit, Property 24: One log entry per executed step (Validates: Requirements 10.12)', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async ({ specs, pauseAfter }) => {
        const dir = mkdtempSync(join(tmpdir(), 'lmt-log-'));
        try {
          const steps: RestoreStep[] = specs.map((s, i) => ({
            id: `s${i}`,
            itemId: `item${i}`,
            // Dependencies only point at earlier steps, so the plan is acyclic.
            dependsOn: i === 0 ? [] : [...new Set(s.deps.map((d) => `s${d % i}`))],
            automated: true,
            requiresAdmin: s.requiresAdmin,
            command: `cmd ${i}`,
          }));
          const plan: Plan = { steps, checklist: [] };
          const behaviour = new Map(specs.map((s, i) => [`s${i}`, s.behaviour]));
          const approved = specs.flatMap((s, i) => (s.adminApproved ? [`s${i}`] : []));

          const initial = newRunState(plan);
          specs.forEach((s, i) => {
            if (s.priorSucceeded) initial.steps[`s${i}`] = 'succeeded';
          });

          const runCalls: string[] = [];
          const exec: StepExec = {
            describe: (st) => `do ${st.id}`,
            async run(st) {
              runCalls.push(st.id);
              const b = behaviour.get(st.id);
              if (b === 'throw') throw new Error(`boom ${st.id}`);
              return b === 'ok' ? { ok: true, output: 'done' } : { ok: false, error: 'nope' };
            },
          };

          let polls = 0;
          const logPath = join(dir, 'logs', 'restore.jsonl');
          const result = await runPlan(plan, initial, exec, {
            dryRun: false,
            logPath,
            statePath: join(dir, 'state.json'),
            backupRoot: join(dir, 'backups'),
            confirmAdmin: () => approved,
            pause: pauseAfter === undefined ? undefined : () => ++polls >= pauseAfter,
          });

          const fileLog: LogEntry[] = !existsLog(logPath)
            ? []
            : readFileSync(logPath, 'utf8')
                .split('\n')
                .filter((l) => l.length > 0)
                .map((l) => JSON.parse(l) as LogEntry);

          // A step was executed (processed) if it was not already succeeded and its status moved off pending.
          const processed = steps.filter((st) => initial.steps[st.id] !== 'succeeded' && result.steps[st.id] !== 'pending');
          const ids = processed.map((st) => st.id).sort();

          for (const log of [result.log, fileLog]) {
            if (log.map((e) => e.stepId).sort().join(',') !== ids.join(',')) {
              throw new Error(`log ids ${JSON.stringify(log.map((e) => e.stepId))} != processed ${JSON.stringify(ids)}`);
            }
            for (const e of log) {
              if (Number.isNaN(Date.parse(e.timestamp))) throw new Error(`bad timestamp ${e.timestamp}`);
              if (e.outcome !== result.steps[e.stepId]) throw new Error(`outcome ${e.outcome} != status ${String(result.steps[e.stepId])} for ${e.stepId}`);
            }
          }
          // Every step the fake executor ran has exactly one succeeded/failed entry.
          const ranEntries = result.log.filter((e) => e.outcome === 'succeeded' || e.outcome === 'failed').map((e) => e.stepId).sort();
          if (ranEntries.join(',') !== [...runCalls].sort().join(',')) {
            throw new Error('executed steps do not match run log entries');
          }
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }),
      { numRuns: 120 },
    );
  });
});

function existsLog(p: string): boolean {
  try {
    readFileSync(p);
    return true;
  } catch {
    return false;
  }
}
