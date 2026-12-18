import { join } from 'node:path';
import type { Plan } from '../core/plan.js';
import type { ProcessExec } from '../runner/process.js';
import {
  createPowerShellStepExec,
  runPlan,
  type RestoreRunOptions,
  type RunState,
} from '../runner/restoreEngine.js';

/** Runs a Plan. Injectable so routes can be tested without PowerShell. */
export type RestoreRunner = (
  plan: Plan,
  state: RunState,
  opts: RestoreRunOptions,
) => Promise<RunState>;

export interface EngineRunnerConfig {
  root: string;
  /** Folder holding decrypted payload files that replace <bundle> in commands. */
  payloadRoot: string;
  /** Folder for run state, restore log and backups. */
  dataDir: string;
  exec?: ProcessExec;
  /** Secret values to mask in engine logs. */
  secrets: () => string[];
}

/** Default runner: the Restore Engine with the real PowerShell step executor. */
export function createEngineRunner(cfg: EngineRunnerConfig): RestoreRunner {
  return (plan, state, opts) => {
    const stepExec = createPowerShellStepExec({
      restorersDir: join(cfg.root, 'powershell', 'restorers'),
      payloadRoot: cfg.payloadRoot,
      ...(cfg.exec ? { run: cfg.exec } : {}),
    });
    return runPlan(plan, state, stepExec, {
      statePath: join(cfg.dataDir, 'run-state.json'),
      logPath: join(cfg.dataDir, 'restore-steps.jsonl'),
      backupRoot: join(cfg.dataDir, 'backups'),
      secrets: cfg.secrets(),
      ...opts,
    });
  };
}
