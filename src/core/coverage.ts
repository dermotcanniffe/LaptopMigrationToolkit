import type { CoverageDecision, FolderInfo, Manifest, RepoInfo, RiskFlag } from './types.js';

/** Risk flags for a repository: dirty, unpushed, stash, noRemote. Empty means safe. */
export function repoRisk(r: RepoInfo): RiskFlag[] {
  const flags: RiskFlag[] = [];
  if (r.dirty) flags.push('dirty');
  if (r.unpushedCommits > 0) flags.push('unpushed');
  if (r.stashes > 0) flags.push('stash');
  if (r.remote === undefined || r.remote.trim() === '') flags.push('noRemote');
  return flags;
}

/** Normalise a Windows path for case-insensitive comparison. */
function normalizePath(p: string): string {
  let n = p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
  // Keep a leading UNC double slash.
  if (p.startsWith('\\\\') || p.startsWith('//')) n = '/' + n;
  if (n.length > 1 && n.endsWith('/')) n = n.slice(0, -1);
  return n;
}

/** True if `child` equals `parent` or lies beneath it, respecting path boundaries. */
export function isPathInside(child: string, parent: string): boolean {
  const c = normalizePath(child);
  const p = normalizePath(parent);
  if (p === '') return false;
  if (c === p) return true;
  const prefix = p.endsWith('/') ? p : p + '/';
  return c.startsWith(prefix);
}

/** Folders that are neither inside a risk-free repository nor inside the Drive root. */
export function uncoveredFolders(
  folders: FolderInfo[],
  repos: RepoInfo[],
  driveRoot: string,
): FolderInfo[] {
  const safeRepos = repos.filter((r) => repoRisk(r).length === 0);
  return folders.filter((f) => {
    if (driveRoot.trim() !== '' && isPathInside(f.path, driveRoot)) return false;
    return !safeRepos.some((r) => isPathInside(f.path, r.path));
  });
}

/** Total size in bytes of the given folders; unknown sizes count as zero. */
export function totalFolderSize(folders: FolderInfo[]): number {
  return folders.reduce((sum, f) => sum + (f.sizeBytes ?? 0), 0);
}

/** Record a user decision for an uncovered folder, returning a new manifest. */
export function recordCoverageDecision(
  manifest: Manifest,
  folderPath: string,
  decision: CoverageDecision,
): Manifest {
  return {
    ...manifest,
    coverageDecisions: { ...manifest.coverageDecisions, [folderPath]: decision },
  };
}
