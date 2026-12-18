import { classify, effective, type RuleSet } from './classifier.js';
import { compareVersions } from './flags.js';
import type { Manifest, MigrationItem } from './types.js';

/** Checklist state keyed by Manual item id. A true value means the user checked it off. */
export type ChecklistState = Record<string, boolean>;

export type VerifyStatus = 'present' | 'missing' | 'different';

export interface VerifyEntry {
  itemId: string;
  name: string;
  disposition: 'Migrate' | 'ReinstallFresh';
  status: VerifyStatus;
  note?: string;
}

export interface ManualEntry {
  itemId: string;
  name: string;
  checked: boolean;
}

export interface VerifyReport {
  entries: VerifyEntry[];
  manual: ManualEntry[];
  complete: boolean;
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(obj[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function compareItem(
  expected: MigrationItem,
  actual: MigrationItem,
  disposition: 'Migrate' | 'ReinstallFresh',
): { status: VerifyStatus; note?: string } {
  if (disposition === 'ReinstallFresh') {
    const want = expected.installedVersion;
    const got = actual.installedVersion;
    if (want === undefined || got === undefined || want === got) return { status: 'present' };
    const cmp = compareVersions(got, want);
    if (cmp === undefined || cmp === 0) return { status: 'present' };
    if (cmp > 0) return { status: 'present', note: `Newer version on Target Device: ${got} (Manifest: ${want}).` };
    return { status: 'different', note: `Older version on Target Device: ${got} (Manifest: ${want}).` };
  }
  if (expected.installedVersion !== actual.installedVersion) {
    return {
      status: 'different',
      note: `Version differs: Target ${actual.installedVersion ?? 'none'}, Manifest ${expected.installedVersion ?? 'none'}.`,
    };
  }
  if (stable(expected.details) !== stable(actual.details)) {
    return { status: 'different', note: 'Content differs from the Manifest.' };
  }
  return { status: 'present' };
}

/** Compares Target Device items with the Manifest. Skip items are ignored. */
export function verify(
  manifest: Manifest,
  target: MigrationItem[],
  checklist: ChecklistState,
  rules: RuleSet,
): VerifyReport {
  const proposals = new Map(classify(manifest.items, rules).map((p) => [p.itemId, p]));
  const targetById = new Map(target.map((t) => [t.id, t]));
  const entries: VerifyEntry[] = [];
  const manual: ManualEntry[] = [];

  for (const item of manifest.items) {
    const proposal = proposals.get(item.id);
    if (!proposal) continue;
    const disposition = effective(item, proposal, manifest.overrides);
    if (disposition === 'Manual') {
      manual.push({ itemId: item.id, name: item.name, checked: checklist[item.id] === true });
    } else if (disposition === 'Migrate' || disposition === 'ReinstallFresh') {
      const actual = targetById.get(item.id);
      const base = { itemId: item.id, name: item.name, disposition };
      if (!actual) {
        entries.push({ ...base, status: 'missing' });
      } else {
        const { status, note } = compareItem(item, actual, disposition);
        entries.push(note === undefined ? { ...base, status } : { ...base, status, note });
      }
    }
  }

  const complete =
    entries.every((e) => e.status === 'present') && manual.every((m) => m.checked);
  return { entries, manual, complete };
}

/** Ids of missing items, for re-running the Restore Plan on only those items. */
export function missingItemIds(report: VerifyReport): string[] {
  return report.entries.filter((e) => e.status === 'missing').map((e) => e.itemId);
}
