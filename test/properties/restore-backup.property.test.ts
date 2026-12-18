import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import fc from 'fast-check';
import type { Plan } from '../../src/core/plan.js';
import type { RestoreStep } from '../../src/core/types.js';
import { newRunState, runPlan } from '../../src/runner/restoreEngine.js';
import type { StepExec } from '../../src/runner/restoreEngine.js';

const bytes = fc.uint8Array({ minLength: 0, maxLength: 512 });

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

describe('Feature: laptop-migration-toolkit, Property 23: Backup before overwrite', () => {
  /** **Validates: Requirements 10.10** */
  it('recovers the original content of every overwritten file from the backup folder', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ original: bytes, replacement: bytes }), { minLength: 1, maxLength: 3 }),
        async (files) => {
          const tmp = mkdtempSync(join(tmpdir(), 'lmt-p23-'));
          try {
            const targets = files.map((f, i) => {
              const p = join(tmp, `target-${String(i)}.bin`);
              writeFileSync(p, f.original);
              return p;
            });
            const step: RestoreStep = {
              id: 's1',
              itemId: 'i1',
              dependsOn: [],
              automated: true,
              requiresAdmin: false,
              command: 'overwrite',
            };
            const plan: Plan = { steps: [step], checklist: [] };
            const exec: StepExec = {
              describe: () => 'overwrite files',
              overwriteTargets: () => targets,
              run: async () => {
                targets.forEach((p, i) => writeFileSync(p, files[i]!.replacement));
                return { ok: true };
              },
            };
            const backupRoot = join(tmp, 'backups');
            const out = await runPlan(plan, newRunState(plan), exec, {
              dryRun: false,
              backupRoot,
              now: () => new Date('2025-01-02T03:04:05.678Z'),
            });
            if (out.steps['s1'] !== 'succeeded') return false;
            const backed = walk(backupRoot);
            return targets.every((p, i) => {
              const name = `target-${String(i)}.bin`;
              const hits = backed.filter((b) => b.endsWith(name));
              return (
                hits.length === 1 &&
                Buffer.compare(readFileSync(hits[0]!), Buffer.from(files[i]!.original)) === 0 &&
                Buffer.compare(readFileSync(p), Buffer.from(files[i]!.replacement)) === 0
              );
            });
          } finally {
            rmSync(tmp, { recursive: true, force: true });
          }
        },
      ),
      { numRuns: 75 },
    );
  });
});
