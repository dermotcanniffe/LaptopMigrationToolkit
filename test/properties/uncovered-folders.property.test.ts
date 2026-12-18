import { describe, it } from 'vitest';
import fc from 'fast-check';
import { uncoveredFolders, type FolderInfo, type RepoInfo } from '../../src/core/index.js';

// Feature: laptop-migration-toolkit, Property 15: Uncovered folders

/** Small segment pool so containment and sibling-prefix collisions are common. */
const SEGMENTS = ['Code', 'App', 'AppOther', 'App2', 'Docs', 'My App', 'app'];

const caseArb = (s: string): fc.Arbitrary<string> =>
  fc.constantFrom(s, s.toLowerCase(), s.toUpperCase());

const segmentArb = fc
  .constantFrom(...SEGMENTS)
  .chain((s) => caseArb(s));

const separatorArb = fc.constantFrom('\\', '/', '\\\\', '//', '/\\');
const driveArb = fc.constantFrom('C:', 'c:', 'D:');

/** A Windows path built from drive + segments with varied separators and optional trailing separator. */
const pathArb = fc
  .record({
    drive: driveArb,
    segs: fc.array(segmentArb, { minLength: 0, maxLength: 4 }),
    seps: fc.array(separatorArb, { minLength: 5, maxLength: 5 }),
    trailing: fc.option(separatorArb, { nil: undefined }),
  })
  .map(({ drive, segs, seps, trailing }) => {
    let p = drive;
    segs.forEach((s, i) => {
      p += seps[i] + s;
    });
    if (trailing !== undefined && segs.length > 0) p += trailing;
    if (segs.length === 0) p += seps[0];
    return p;
  });

const repoArb: fc.Arbitrary<RepoInfo> = fc.record({
  path: pathArb,
  remote: fc.option(fc.constantFrom('', '  ', 'https://example.com/r.git'), { nil: undefined }),
  dirty: fc.boolean(),
  unpushedCommits: fc.integer({ min: 0, max: 2 }),
  stashes: fc.integer({ min: 0, max: 2 }),
});

const folderArb: fc.Arbitrary<FolderInfo> = fc.record({
  path: pathArb,
  sizeBytes: fc.option(fc.integer({ min: 0, max: 1_000_000 }), { nil: undefined }),
});

const driveRootArb = fc.oneof({ weight: 4, arbitrary: pathArb }, { weight: 1, arbitrary: fc.constantFrom('', '   ') });

// Independent reference: compare lowercased path segments (separators collapsed).
function segs(p: string): string[] {
  return p
    .toLowerCase()
    .split(/[\\/]+/)
    .filter((s) => s !== '');
}
function refInside(child: string, parent: string): boolean {
  const c = segs(child);
  const par = segs(parent);
  if (par.length === 0) return false;
  return par.length <= c.length && par.every((s, i) => s === c[i]);
}
function refSafe(r: RepoInfo): boolean {
  return !r.dirty && r.unpushedCommits === 0 && r.stashes === 0 && (r.remote ?? '').trim() !== '';
}

describe('Property 15: Uncovered folders', () => {
  it('Feature: laptop-migration-toolkit, Property 15: Uncovered folders', () => {
    fc.assert(
      fc.property(
        fc.array(folderArb, { maxLength: 10 }),
        fc.array(repoArb, { maxLength: 5 }),
        driveRootArb,
        (folders, repos, driveRoot) => {
          const expected = folders.filter(
            (f) =>
              !refInside(f.path, driveRoot) &&
              !repos.some((r) => refSafe(r) && refInside(f.path, r.path)),
          );
          const actual = uncoveredFolders(folders, repos, driveRoot);
          if (actual.length !== expected.length) return false;
          return actual.every((f, i) => f === expected[i]);
        },
      ),
      { numRuns: 500 },
    );
  });

  it('sibling-prefix names are not treated as inside (C:\\Code\\AppOther vs C:\\Code\\App)', () => {
    fc.assert(
      fc.property(separatorArb, caseArb('AppOther'), (sep, other) => {
        const repo: RepoInfo = {
          path: 'C:\\Code\\App',
          remote: 'https://example.com/r.git',
          dirty: false,
          unpushedCommits: 0,
          stashes: 0,
        };
        const f: FolderInfo = { path: `C:${sep}Code${sep}${other}` };
        const res = uncoveredFolders([f], [repo], '');
        return res.length === 1;
      }),
      { numRuns: 100 },
    );
  });
});
