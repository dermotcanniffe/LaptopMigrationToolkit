import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join, parse as parsePath } from 'node:path';
import { redact } from '../core/secrets.js';
import type { Plan } from '../core/plan.js';
import type { RestoreStep } from '../core/types.js';
import { expandEnv } from './env.js';
import { execPowerShell } from './process.js';
import type { ProcessExec } from './process.js';

export type StepStatus = 'pending' | 'succeeded' | 'failed' | 'skipped';
export type LogOutcome = 'succeeded' | 'failed' | 'skipped' | 'dry-run';

export interface LogEntry {
  timestamp: string;
  stepId: string;
  outcome: LogOutcome;
  message: string;
}

/** Status per step id plus the log of this and earlier runs. Saved to disk after each step. */
export interface RunState {
  steps: Record<string, StepStatus>;
  log: LogEntry[];
}

export interface StepResult {
  ok: boolean;
  output?: string;
  error?: string;
}

/** Everything the engine needs from the outside world to run a step. Injectable for tests. */
export interface StepExec {
  /** Non-mutating text describing what the step would do. The only call made in a dry run. */
  describe(step: RestoreStep): string;
  /** Mutating. Runs the step. A thrown error counts as failure. */
  run(step: RestoreStep, ctx: { backupDir: string }): Promise<StepResult>;
  /** Paths the step will overwrite. The engine copies existing ones to the backup folder first. */
  overwriteTargets?(step: RestoreStep): string[];
}

export interface RestoreRunOptions {
  dryRun: boolean;
  /** Polled after each executed step. True stops the run; unprocessed steps stay as they were. */
  pause?: () => boolean;
  /** Called once before running with the pending steps that need elevation. Returns the step ids to run. */
  confirmAdmin?: (steps: RestoreStep[]) => string[] | Promise<string[]>;
  /** Where RunState is saved after each step. */
  statePath?: string;
  /** Where log entries are appended as JSON lines. */
  logPath?: string;
  /** Parent of the backups/<timestamp>/ folder. Defaults to "backups". */
  backupRoot?: string;
  /** Secret values to mask in every log message. */
  secrets?: string[];
  now?: () => Date;
}

export function newRunState(plan: Plan): RunState {
  return { steps: Object.fromEntries(plan.steps.map((s) => [s.id, 'pending' as const])), log: [] };
}

export function saveRunState(path: string, state: RunState): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
  renameSync(tmp, path);
}

/** Loads saved state, or returns a fresh pending state when the file is missing or unreadable. */
export function loadRunState(path: string, plan: Plan): RunState {
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<RunState>;
    const fresh = newRunState(plan);
    for (const id of Object.keys(fresh.steps)) {
      const s = raw.steps?.[id];
      if (s === 'succeeded' || s === 'failed' || s === 'skipped' || s === 'pending') fresh.steps[id] = s;
    }
    fresh.log = Array.isArray(raw.log) ? raw.log : [];
    return fresh;
  } catch {
    return newRunState(plan);
  }
}

const stampForPath = (d: Date): string => d.toISOString().replace(/[:.]/g, '-');

/** Copies an existing file or folder into the backup folder, keeping its path below the drive root. */
function backupPath(src: string, backupDir: string): void {
  const { root } = parsePath(src);
  const rel = src.slice(root.length).replace(/[:*?"<>|]/g, '_');
  const dest = join(backupDir, root.replace(/[:\\/]/g, '') || '_', rel);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
}

/**
 * Runs (or describes) the plan in order. Steps whose dependencies did not succeed are skipped;
 * independent steps continue. Steps already succeeded in `state` are not run again.
 * Returns a new state; the input is not modified.
 */
export async function runPlan(
  plan: Plan,
  state: RunState,
  exec: StepExec,
  opts: RestoreRunOptions,
): Promise<RunState> {
  const now = opts.now ?? ((): Date => new Date());
  const secrets = opts.secrets ?? [];
  const next: RunState = { steps: { ...state.steps }, log: [...state.log] };
  const status = (id: string): StepStatus => next.steps[id] ?? 'pending';

  const record = (stepId: string, outcome: LogOutcome, message: string): void => {
    const entry: LogEntry = {
      timestamp: now().toISOString(),
      stepId: redact(stepId, secrets),
      outcome,
      message: redact(message, secrets),
    };
    next.log.push(entry);
    if (opts.logPath) {
      mkdirSync(dirname(opts.logPath), { recursive: true });
      appendFileSync(opts.logPath, JSON.stringify(entry) + '\n', 'utf8');
    }
  };
  const save = (): void => {
    if (opts.statePath && !opts.dryRun) saveRunState(opts.statePath, next);
  };

  if (opts.dryRun) {
    for (const step of plan.steps) {
      if (status(step.id) === 'succeeded') continue;
      const admin = step.requiresAdmin ? ' [requires administrator]' : '';
      record(step.id, 'dry-run', `${exec.describe(step)}${admin}`);
    }
    return next;
  }

  const todo = plan.steps.filter((s) => status(s.id) !== 'succeeded');
  let approved: Set<string> | undefined;
  const adminSteps = todo.filter((s) => s.requiresAdmin);
  if (adminSteps.length > 0 && opts.confirmAdmin) {
    approved = new Set(await opts.confirmAdmin(adminSteps));
  }

  const backupDir = join(opts.backupRoot ?? 'backups', stampForPath(now()));

  for (const step of todo) {
    const blocker = step.dependsOn.find((d) => plan.steps.some((s) => s.id === d) && status(d) !== 'succeeded');
    if (blocker !== undefined) {
      next.steps[step.id] = 'skipped';
      record(step.id, 'skipped', `Skipped: dependency ${blocker} is ${status(blocker)}.`);
      save();
      continue;
    }
    if (step.requiresAdmin && approved && !approved.has(step.id)) {
      next.steps[step.id] = 'skipped';
      record(step.id, 'skipped', 'Skipped: administrator rights declined.');
      save();
      continue;
    }
    try {
      for (const target of exec.overwriteTargets?.(step) ?? []) {
        if (existsSync(target)) backupPath(target, backupDir);
      }
      const result = await exec.run(step, { backupDir });
      if (result.ok) {
        next.steps[step.id] = 'succeeded';
        record(step.id, 'succeeded', result.output?.trim() || exec.describe(step));
      } else {
        next.steps[step.id] = 'failed';
        record(step.id, 'failed', result.error?.trim() || result.output?.trim() || 'Step failed.');
      }
    } catch (err) {
      next.steps[step.id] = 'failed';
      record(step.id, 'failed', err instanceof Error ? err.message : String(err));
    }
    save();
    if (opts.pause?.()) break;
  }
  return next;
}

const BUNDLE_TOKEN = '<bundle>';
const SQ = "'((?:[^']|'')*)'";

/** Paths a step overwrites, taken from the command shapes the Plan Builder produces. */
export function overwriteTargets(step: RestoreStep): string[] {
  const unq = (s: string | undefined): string => (s ?? '').replace(/''/g, "'");
  const copy = new RegExp(`^Copy-Item -LiteralPath ${SQ} -Destination ${SQ}`).exec(step.command);
  if (copy?.[2]) return [unq(copy[2])];
  const hosts = new RegExp(`^Add-Content -Path ${SQ}`).exec(step.command);
  if (hosts?.[1]) return [unq(hosts[1])];
  const secret = new RegExp(`^Restore-Secret .*-Destination ${SQ}`).exec(step.command);
  if (secret?.[1]) return [unq(secret[1])];
  return [];
}

export interface PowerShellExecOptions {
  /** Folder with Invoke-Step.ps1 (powershell/restorers). */
  restorersDir: string;
  /** Folder holding decrypted payload files, substituted for <bundle> in commands. */
  payloadRoot: string;
  /** Decrypted Secret Bundle entries as a JSON file written by Node. Deleted by the caller. */
  secretPayloadPath?: string;
  run?: ProcessExec;
  timeoutMs?: number;
}

/** Real step executor: runs each command through powershell/restorers/Invoke-Step.ps1. */
export function createPowerShellStepExec(o: PowerShellExecOptions): StepExec {
  const runner = o.run ?? execPowerShell;
  // %APPDATA% and similar are expanded here, on the device that runs the step, so catalog paths work on any profile.
  const resolve = (step: RestoreStep): string => expandEnv(step.command.split(BUNDLE_TOKEN).join(o.payloadRoot));
  return {
    describe: (step) => resolve(step),
    overwriteTargets: (step) => overwriteTargets({ ...step, command: resolve(step) }),
    async run(step, ctx) {
      const args = ['-Command', resolve(step), '-BackupDir', ctx.backupDir];
      if (o.secretPayloadPath) args.push('-SecretPayloadPath', o.secretPayloadPath);
      const r = await runner(join(o.restorersDir, 'Invoke-Step.ps1'), args, { timeoutMs: o.timeoutMs ?? 600_000 });
      if (r.timedOut) return { ok: false, error: 'Timed out.', output: r.stdout };
      if (r.exitCode !== 0) {
        return { ok: false, output: r.stdout, error: r.stderr.trim() || `Exit code ${String(r.exitCode)}.` };
      }
      return { ok: true, output: r.stdout };
    },
  };
}
