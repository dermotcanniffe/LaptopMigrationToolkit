import { describe, it } from 'vitest';
import fc from 'fast-check';
import { repoRisk } from '../../src/core/coverage.js';
import type { RepoInfo } from '../../src/core/types.js';

const blank = fc
  .array(fc.constantFrom(' ', '\t', '\n', '\r', '\u00a0', '\u2003'), { maxLength: 4 })
  .map((a) => a.join(''));

const remoteArb = fc.oneof(
  fc.constant(undefined),
  blank,
  fc.webUrl(),
  fc.string({ minLength: 1 }).filter((s) => s.trim() !== ''),
);

const repoArb: fc.Arbitrary<RepoInfo> = fc.record(
  {
    path: fc.string(),
    remote: remoteArb,
    dirty: fc.boolean(),
    unpushedCommits: fc.oneof(fc.constant(0), fc.nat({ max: 1000 })),
    stashes: fc.oneof(fc.constant(0), fc.nat({ max: 1000 })),
  },
  { requiredKeys: ['path', 'dirty', 'unpushedCommits', 'stashes'] },
) as fc.Arbitrary<RepoInfo>;

// Feature: laptop-migration-toolkit, Property 14: Repository risk flags
describe('Property 14: Repository risk flags', () => {
  it('repoRisk is non-empty iff dirty, unpushed, stashes, or no/blank remote; flags match causes', () => {
    // **Validates: Requirements 7.2, 7.3**
    fc.assert(
      fc.property(repoArb, (r) => {
        const flags = repoRisk(r);
        const noRemote = r.remote === undefined || r.remote.trim() === '';
        const expected = {
          dirty: r.dirty,
          unpushed: r.unpushedCommits > 0,
          stash: r.stashes > 0,
          noRemote,
        };
        const anyCause = Object.values(expected).some(Boolean);
        if ((flags.length > 0) !== anyCause) return false;
        if (new Set(flags).size !== flags.length) return false;
        for (const [name, cause] of Object.entries(expected)) {
          if (flags.includes(name as never) !== cause) return false;
        }
        return flags.length === Object.values(expected).filter(Boolean).length;
      }),
      { numRuns: 200 },
    );
  });
});
