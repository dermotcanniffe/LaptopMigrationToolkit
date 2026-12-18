import { spawn } from 'node:child_process';

export interface ProcessResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** Runs a PowerShell script file and resolves with its output. Rejects only on spawn errors. */
export type ProcessExec = (
  script: string,
  args: string[],
  opts: { timeoutMs: number },
) => Promise<ProcessResult>;

export const DEFAULT_TIMEOUT_MS = 120_000;

/** Real executor: powershell.exe -NoProfile -ExecutionPolicy Bypass -File <script> [args]. */
export const execPowerShell: ProcessExec = (script, args, { timeoutMs }) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d));
    child.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve({ exitCode: code, stdout, stderr, timedOut });
      }
    });
  });
