import { z } from 'zod';
import { MigrationItemSchema } from '../core/types.js';
import type { Category, CollectorReportEntry, MigrationItem } from '../core/types.js';
import { DEFAULT_TIMEOUT_MS } from './process.js';
import type { ProcessExec } from './process.js';

export interface CollectorDef {
  id: string;
  category: Category;
  script: string;
  requiresAdmin: boolean;
  timeoutMs?: number;
}

export interface CollectorResult {
  id: string;
  status: 'ok' | 'failed' | 'partial';
  items: MigrationItem[];
  durationMs: number;
  error?: string;
  warning?: string;
}

export interface RunOptions {
  /** Whether the current process is elevated. Defaults to false. */
  elevated?: boolean;
  /** Timeout for Collectors that do not set their own. */
  defaultTimeoutMs?: number;
  /** Clock, injectable for tests. */
  now?: () => number;
  /** Called when a Collector starts and when it finishes. */
  onProgress?: (e: CollectorProgress) => void;
}

export type CollectorProgress =
  | { type: 'start'; id: string; index: number; total: number }
  | { type: 'finish'; id: string; index: number; total: number; result: CollectorResult };

const ItemsSchema = z.array(MigrationItemSchema);

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function runOne(
  def: CollectorDef,
  exec: ProcessExec,
  opts: RunOptions,
): Promise<CollectorResult> {
  const now = opts.now ?? Date.now;
  const start = now();
  const timeoutMs = def.timeoutMs ?? opts.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  const done = (r: Omit<CollectorResult, 'id' | 'durationMs'>): CollectorResult => ({
    id: def.id,
    durationMs: Math.max(0, now() - start),
    ...r,
  });
  const fail = (error: string): CollectorResult => done({ status: 'failed', items: [], error });

  try {
    const res = await exec(def.script, [], { timeoutMs });
    if (res.timedOut) return fail(`Collector timed out after ${timeoutMs} ms`);
    if (res.exitCode !== 0) {
      const detail = res.stderr.trim();
      return fail(`Collector exited with code ${res.exitCode ?? 'unknown'}${detail ? `: ${detail}` : ''}`);
    }
    let json: unknown;
    try {
      json = JSON.parse(res.stdout.replace(/^\uFEFF/, ''));
    } catch (e) {
      return fail(`Collector printed invalid JSON: ${message(e)}`);
    }
    const parsed = ItemsSchema.safeParse(json);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return fail(`Collector output is not a valid item list at ${issue?.path.join('.') ?? ''}: ${issue?.message ?? ''}`);
    }
    if (def.requiresAdmin && !opts.elevated) {
      return done({
        status: 'partial',
        items: parsed.data,
        warning: `Collector ${def.id} needs administrator rights. Results may be incomplete.`,
      });
    }
    return done({ status: 'ok', items: parsed.data });
  } catch (e) {
    return fail(message(e));
  }
}

/**
 * Runs the enabled Collectors (all when `enabledIds` is undefined) one after another.
 * A failure in one Collector never stops the others.
 */
export async function runCollectors(
  defs: CollectorDef[],
  enabledIds: string[] | undefined,
  exec: ProcessExec,
  opts: RunOptions = {},
): Promise<CollectorResult[]> {
  const selected = enabledIds ? new Set(enabledIds) : undefined;
  const results: CollectorResult[] = [];
  const todo = defs.filter((d) => !selected || selected.has(d.id));
  for (const [i, def] of todo.entries()) {
    const base = { id: def.id, index: i + 1, total: todo.length };
    opts.onProgress?.({ type: 'start', ...base });
    const result = await runOne(def, exec, opts);
    results.push(result);
    opts.onProgress?.({ type: 'finish', ...base, result });
  }
  return results;
}

/** Per-Collector report for the Manifest. */
export function toCollectorReport(results: CollectorResult[]): CollectorReportEntry[] {
  return results.map((r) => ({
    id: r.id,
    status: r.status,
    count: r.items.length,
    durationMs: r.durationMs,
    ...(r.error !== undefined ? { error: r.error } : {}),
    ...(r.warning !== undefined ? { warning: r.warning } : {}),
  }));
}
