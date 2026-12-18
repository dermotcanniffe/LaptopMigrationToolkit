import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { redact } from '../core/secrets.js';

/**
 * Writes run logs to a local folder. Every line passes through `redact` with all
 * Secret values known to the server before it reaches disk.
 */
export class RunLogger {
  private readonly secrets = new Set<string>();
  private file: string | undefined;

  constructor(private readonly dir: string) {}

  /** Register Secret values to mask in all later output. */
  addSecrets(values: Iterable<string>): void {
    for (const v of values) if (v.length > 0) this.secrets.add(v);
  }

  secretValues(): string[] {
    return [...this.secrets];
  }

  /** Start a new log file for an audit or restore run. */
  startRun(kind: string, now: Date = new Date()): string {
    mkdirSync(this.dir, { recursive: true });
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    this.file = join(this.dir, `${kind}-${stamp}.log`);
    this.log('info', `Started ${kind} run`, now);
    return this.file;
  }

  log(level: 'info' | 'warn' | 'error', message: string, now: Date = new Date()): void {
    if (!this.file) this.startRun('general', now);
    const line = redact(`${now.toISOString()} ${level.toUpperCase()} ${message}`, this.secretValues())
      .replace(/\r?\n/g, ' ');
    appendFileSync(this.file as string, line + '\n', 'utf8');
  }

  /** The last `limit` log lines across all log files, oldest first. */
  read(limit = 500): { files: string[]; lines: string[] } {
    if (!existsSync(this.dir)) return { files: [], lines: [] };
    const files = readdirSync(this.dir).filter((f) => f.endsWith('.log')).sort();
    const lines: string[] = [];
    for (const f of files) {
      lines.push(...readFileSync(join(this.dir, f), 'utf8').split('\n').filter((l) => l !== ''));
    }
    // Redact again on read in case secrets were registered after a line was written.
    const safe = lines.slice(-limit).map((l) => redact(l, this.secretValues()));
    return { files, lines: safe };
  }
}
