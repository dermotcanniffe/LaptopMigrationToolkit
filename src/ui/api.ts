import type {
  Category,
  CollectorReportEntry,
  CoverageDecision,
  Disposition,
  ImprovementFlag,
  MigrationItem,
  Override,
  Proposal,
  RestoreStep,
  RiskFlag,
  ChecklistEntry,
} from '../core/types.js';

export type FlagKind = ImprovementFlag['kind'];

export interface Status {
  host: string;
  platform: string;
  release: string;
  windows11: boolean;
  warning?: string;
  manifestLoaded: boolean;
  itemCount: number;
  restoring: boolean;
}

export interface Row {
  item: MigrationItem;
  proposal?: Proposal;
  disposition: Disposition;
  override?: Override;
  flags: FlagKind[];
  step?: RestoreStep;
  checklist?: string;
}

export interface Inventory {
  items: Row[];
  counts: { byDisposition: Record<Disposition, number>; byCategory: Record<Category, number> };
  collectorReport: CollectorReportEntry[];
  cycle?: string[];
}

export interface CoverageReport {
  repos: { path: string; remote?: string; dirty: boolean; unpushedCommits: number; stashes: number; risk: RiskFlag[] }[];
  uncovered: { path: string; sizeBytes?: number }[];
  uncoveredSizeBytes: number;
  decisions: Record<string, CoverageDecision>;
}

export interface Plan {
  steps: RestoreStep[];
  checklist: ChecklistEntry[];
}

export type StepStatus = 'pending' | 'succeeded' | 'failed' | 'skipped';

export interface RunState {
  steps: Record<string, StepStatus>;
  log: { timestamp: string; stepId: string; outcome: string; message: string }[];
}

export interface VerifyReport {
  entries: { itemId: string; name: string; disposition: string; status: 'present' | 'missing' | 'different'; note?: string }[];
  manual: { itemId: string; name: string; checked: boolean }[];
  complete: boolean;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Calls the local JSON API. Throws ApiError with the server's message on a non-2xx reply. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const message = typeof data['error'] === 'string' ? data['error'] : `Request failed (${res.status})`;
    throw new ApiError(message, res.status, data);
  }
  return data as T;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function formatBytes(n: number | undefined): string {
  if (n === undefined) return 'unknown';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? v : v.toFixed(1)} ${units[i]}`;
}

export const DISPOSITION_LABELS: Record<Disposition, string> = {
  Migrate: 'Migrate',
  ReinstallFresh: 'Reinstall fresh',
  Skip: 'Skip',
  Manual: 'Manual',
};

export const CATEGORY_LABELS: Record<Category, string> = {
  Packages: 'Packages',
  Applications: 'Applications',
  ApplicationSettings: 'Application settings',
  WindowsSettings: 'Windows settings',
  Network: 'Network',
  Peripherals: 'Peripherals',
  DeveloperEnvironment: 'Developer environment',
  DataLocations: 'Data locations',
  Secrets: 'Secrets',
};

export const FLAG_LABELS: Record<FlagKind, string> = {
  newerVersion: 'Newer version available',
  multiSource: 'Listed under several sources',
  unused: 'Not launched in 180 days',
};

/** Inputs shared by every restore run, kept in the App so they survive switching views. */
export interface RestoreOptions {
  payloadPath: string;
  bundlePath: string;
  passphrase: string;
  allowAdmin: boolean;
}

export const EMPTY_RESTORE_OPTIONS: RestoreOptions = { payloadPath: '', bundlePath: '', passphrase: '', allowAdmin: false };

/** Body for POST /api/restore. Empty fields are left out so the server defaults apply. */
export function restoreBody(o: RestoreOptions, dryRun: boolean, onlyItemIds?: string[]): Record<string, unknown> {
  return {
    dryRun,
    allowAdmin: o.allowAdmin,
    ...(o.payloadPath.trim() ? { payloadPath: o.payloadPath.trim() } : {}),
    ...(o.bundlePath.trim() && o.passphrase ? { bundlePath: o.bundlePath.trim(), passphrase: o.passphrase } : {}),
    ...(onlyItemIds ? { onlyItemIds } : {}),
  };
}

/** Runs a server action with status reporting, then refreshes the inventory. */
export type Act = (label: string, fn: () => Promise<string | void>) => Promise<void>;
