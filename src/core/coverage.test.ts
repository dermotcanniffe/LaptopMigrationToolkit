import { describe, expect, it } from 'vitest';
import { isPathInside, repoRisk, totalFolderSize, uncoveredFolders } from './coverage.js';
import type { RepoInfo } from './types.js';

const clean: RepoInfo = {
  path: 'C:\\Code\\App',
  remote: 'git@x:app.git',
  dirty: false,
  unpushedCommits: 0,
  stashes: 0,
};

describe('repoRisk', () => {
  it('is empty for a clean repo with a remote', () => {
    expect(repoRisk(clean)).toEqual([]);
  });
  it('flags every risk', () => {
    expect(
      repoRisk({ path: 'C:\\x', dirty: true, unpushedCommits: 2, stashes: 1 }).sort(),
    ).toEqual(['dirty', 'noRemote', 'stash', 'unpushed']);
  });
});

describe('uncoveredFolders', () => {
  it('checks containment case-insensitively with boundaries', () => {
    expect(isPathInside('c:\\code\\app\\src', 'C:\\Code\\App')).toBe(true);
    expect(isPathInside('C:\\Code\\AppOther', 'C:\\Code\\App')).toBe(false);
  });
  it('reports folders outside safe repos and Drive', () => {
    const risky = { ...clean, path: 'C:\\Code\\Risky', dirty: true };
    const folders = [
      { path: 'C:\\code\\app\\docs', sizeBytes: 10 },
      { path: 'C:\\Code\\Risky\\src', sizeBytes: 5 },
      { path: 'G:\\My Drive\\Notes' },
      { path: 'D:\\Other', sizeBytes: 7 },
    ];
    const result = uncoveredFolders(folders, [clean, risky], 'G:\\My Drive\\');
    expect(result.map((f) => f.path)).toEqual(['C:\\Code\\Risky\\src', 'D:\\Other']);
    expect(totalFolderSize(result)).toBe(12);
  });
});
