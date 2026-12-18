import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Plan } from '../src/core/plan.js';
import type { RestoreStep } from '../src/core/types.js';
import {
  createPowerShellStepExec,
  loadRunState,
  newRunState,
  overwriteTargets,
  runPlan,
} from '../src/runner/restoreEngine.js';
import type { StepExec } from '../src/runner/restoreEngine.js';

const step = (id: string, dependsOn: string[] = [], extra: Partial<RestoreStep> = {}): RestoreStep => ({
  id,
  itemId: id,
  dependsOn,
  automated: true,
  requiresAdmin: false,
  command: `do ${id}`,
  ...extra,
});
const planOf = (...steps: RestoreStep[]): Plan => ({ steps, checklist: [] });

function fakeExec(failing: string[] = [], targets: Record<string, string[]> = {}) {
  const runs: string[] = [];
  const describes: string[] = [];
  const exec: StepExec = {
    describe: (s) => {
      describes.push(s.id);
      return `would run ${s.command}`;
    },
    run: async (s) => {
      runs.push(s.id);
      return failing.includes(s.id) ? { ok: false, error: 'boom' } : { ok: true, output: 'ok' };
    },
    overwriteTargets: (s) => targets[s.id] ?? [],
  };
  return { exec, runs, describes };
}

const tmp = (): string => mkdtempSync(join(tmpdir(), 'lmt-restore-'));

describe('runPlan', () => {
  it('dry run describes every step and makes no mutating calls', async () => {
    const plan = planOf(step('a'), step('b', ['a'], { requiresAdmin: true }));
    const { exec, runs, describes } = fakeExec();
    const out = await runPlan(plan, newRunState(plan), exec, { dryRun: true });
    expect(runs).toEqual([]);
    expect(describes).toEqual(['a', 'b']);
    expect(out.log.map((l) => l.outcome)).toEqual(['dry-run', 'dry-run']);
    expect(out.log[1]?.message).toContain('requires administrator');
    expect(Object.values(out.steps)).toEqual(['pending', 'pending']);
  });

  it('skips dependents of a failed step and still runs independent steps', async () => {
    const plan = planOf(step('a'), step('b', ['a']), step('c', ['b']), step('d'));
    const { exec, runs } = fakeExec(['a']);
    const out = await runPlan(plan, newRunState(plan), exec, { dryRun: false });
    expect(out.steps).toEqual({ a: 'failed', b: 'skipped', c: 'skipped', d: 'succeeded' });
    expect(runs).toEqual(['a', 'd']);
  });

  it('resumes: succeeded steps are not run again, failed ones are retried', async () => {
    const plan = planOf(step('a'), step('b', ['a']));
    const state = { steps: { a: 'succeeded' as const, b: 'failed' as const }, log: [] };
    const { exec, runs } = fakeExec();
    const out = await runPlan(plan, state, exec, { dryRun: false });
    expect(runs).toEqual(['b']);
    expect(out.steps.b).toBe('succeeded');
    const again = fakeExec();
    await runPlan(plan, out, again.exec, { dryRun: false });
    expect(again.runs).toEqual([]);
  });

  it('stops after the current step when paused and saves state after each step', async () => {
    const dir = tmp();
    const statePath = join(dir, 'state.json');
    const plan = planOf(step('a'), step('b'), step('c'));
    const { exec, runs } = fakeExec();
    let calls = 0;
    const out = await runPlan(plan, newRunState(plan), exec, {
      dryRun: false,
      statePath,
      pause: () => ++calls === 2,
    });
    expect(runs).toEqual(['a', 'b']);
    expect(out.steps.c).toBe('pending');
    expect(loadRunState(statePath, plan).steps).toEqual({ a: 'succeeded', b: 'succeeded', c: 'pending' });
  });

  it('skips admin steps the user declines, and their dependents', async () => {
    const plan = planOf(step('a', [], { requiresAdmin: true }), step('b', ['a']), step('c', [], { requiresAdmin: true }));
    const { exec, runs } = fakeExec();
    let surfaced: string[] = [];
    const out = await runPlan(plan, newRunState(plan), exec, {
      dryRun: false,
      confirmAdmin: (s) => {
        surfaced = s.map((x) => x.id);
        return ['c'];
      },
    });
    expect(surfaced).toEqual(['a', 'c']);
    expect(out.steps).toEqual({ a: 'skipped', b: 'skipped', c: 'succeeded' });
    expect(runs).toEqual(['c']);
  });

  it('backs up existing content before the step runs', async () => {
    const dir = tmp();
    const target = join(dir, 'settings.json');
    writeFileSync(target, 'original');
    const plan = planOf(step('a'));
    const { exec } = fakeExec([], { a: [target] });
    const backupRoot = join(dir, 'backups');
    await runPlan(plan, newRunState(plan), exec, { dryRun: false, backupRoot });
    const stamp = readdirSync(backupRoot)[0] as string;
    const files = readdirSync(join(backupRoot, stamp), { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => readFileSync(join(e.parentPath, e.name), 'utf8'));
    expect(files).toEqual(['original']);
  });

  it('logs one redacted entry with timestamp and outcome per executed step', async () => {
    const dir = tmp();
    const logPath = join(dir, 'logs', 'restore.jsonl');
    const plan = planOf(step('a'), step('b'));
    const exec: StepExec = {
      describe: () => '',
      run: async (s) => ({ ok: s.id === 'a', output: 'token hunter2 set', error: 'bad hunter2' }),
    };
    const now = (): Date => new Date('2025-01-02T03:04:05Z');
    const out = await runPlan(plan, newRunState(plan), exec, { dryRun: false, logPath, secrets: ['hunter2'], now });
    expect(out.log).toHaveLength(2);
    expect(out.log.map((l) => l.outcome)).toEqual(['succeeded', 'failed']);
    expect(out.log[0]?.timestamp).toBe('2025-01-02T03:04:05.000Z');
    const text = readFileSync(logPath, 'utf8');
    expect(text).not.toContain('hunter2');
    expect(text.trim().split('\n')).toHaveLength(2);
  });
});

describe('PowerShell step executor', () => {
  it('substitutes the payload root, passes arguments, and maps exit codes', async () => {
    const calls: { script: string; args: string[] }[] = [];
    const exec = createPowerShellStepExec({
      restorersDir: 'R',
      payloadRoot: 'P',
      secretPayloadPath: 'S.json',
      run: async (script, args) => {
        calls.push({ script, args });
        return { exitCode: 1, stdout: '', stderr: 'nope', timedOut: false };
      },
    });
    const s = step('a', [], { command: "Copy-Item -LiteralPath '<bundle>\\x' -Destination 'C:\\d' -Recurse -Force" });
    expect(exec.describe(s)).toContain("'P\\x'");
    expect(exec.overwriteTargets?.(s)).toEqual(['C:\\d']);
    const r = await exec.run(s, { backupDir: 'B' });
    expect(r).toMatchObject({ ok: false, error: 'nope' });
    expect(calls[0]?.args).toContain('S.json');
  });

  it('finds overwrite targets for hosts and secrets', () => {
    expect(overwriteTargets(step('h', [], { command: "Add-Content -Path 'C:\\h' -Value (Get-Content 'x')" }))).toEqual(['C:\\h']);
    expect(
      overwriteTargets(step('s', [], { command: "Restore-Secret -Name 'k' -Type 't' -Destination 'C:\\k' # from Secret Bundle" })),
    ).toEqual(['C:\\k']);
  });
});
