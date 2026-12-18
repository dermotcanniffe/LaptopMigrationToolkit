import type {
  ImprovementFlag,
  MigrationItem,
  OverrideMap,
  RestoreStep,
  VersionPolicy,
} from './types.js';

export const UNUSED_DAYS = 180;
export const DEFAULT_VERSION_POLICY: VersionPolicy = 'latest';
const MS_PER_DAY = 24 * 60 * 60 * 1000;

interface ParsedVersion {
  nums: number[];
  prerelease: boolean;
}

function parseVersion(v: string): ParsedVersion | undefined {
  const m = /^\s*v?(\d+(?:\.\d+)*)(.*)$/i.exec(v);
  if (!m) return undefined;
  const nums = (m[1] ?? '').split('.').map((n) => Number.parseInt(n, 10));
  const rest = (m[2] ?? '').trim();
  // A suffix such as "-beta.1" or "rc1" marks a pre-release. Build metadata ("+...") does not.
  const prerelease = /^[-._]?[a-z]/i.test(rest);
  return { nums, prerelease };
}

/**
 * Tolerant semver-ish comparison. Returns a negative number, zero, or a positive number.
 * Returns undefined when either value has no leading numeric version.
 */
export function compareVersions(a: string, b: string): number | undefined {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return undefined;
  const len = Math.max(pa.nums.length, pb.nums.length);
  for (let i = 0; i < len; i++) {
    const d = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0);
    if (d !== 0) return d;
  }
  if (pa.prerelease !== pb.prerelease) return pa.prerelease ? -1 : 1;
  return 0;
}

function isNewer(item: MigrationItem): boolean {
  if (!item.installedVersion || !item.availableVersion) return false;
  const c = compareVersions(item.availableVersion, item.installedVersion);
  return c !== undefined && c > 0;
}

function isUnused(item: MigrationItem, now: Date): boolean {
  if (!item.lastLaunched) return false;
  const t = Date.parse(item.lastLaunched);
  if (Number.isNaN(t)) return false;
  return now.getTime() - t > UNUSED_DAYS * MS_PER_DAY;
}

/** Attach Improvement Flags: newer version, multiple sources, unused for more than 180 days. */
export function flag(items: MigrationItem[], now: Date): ImprovementFlag[] {
  const flags: ImprovementFlag[] = [];
  for (const item of items) {
    if (isNewer(item)) flags.push({ itemId: item.id, kind: 'newerVersion' });
    if (item.source.length > 1) flags.push({ itemId: item.id, kind: 'multiSource' });
    if (isUnused(item, now)) flags.push({ itemId: item.id, kind: 'unused' });
  }
  return flags;
}

/** The user's version policy for an item, or `latest` when none is set. */
export function resolveVersionPolicy(itemId: string, overrides: OverrideMap): VersionPolicy {
  return overrides[itemId]?.versionPolicy ?? DEFAULT_VERSION_POLICY;
}

/** Fill in the version policy on steps that have none. A policy already set is preserved. */
export function applyVersionPolicies(steps: RestoreStep[], overrides: OverrideMap): RestoreStep[] {
  return steps.map((s) => ({
    ...s,
    versionPolicy: s.versionPolicy ?? resolveVersionPolicy(s.itemId, overrides),
  }));
}
