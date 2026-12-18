import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { discoverCandidates, type DirInfo } from '../../src/core/index.js';

const MIN = Date.parse('2000-01-01T00:00:00Z');
const MAX = Date.parse('2040-01-01T00:00:00Z');

const instantArb = fc.integer({ min: MIN, max: MAX }).map((ms) => new Date(ms).toISOString());
const dirsArb = fc.array(
  fc.record({ path: fc.string({ minLength: 1, maxLength: 20 }), modified: instantArb }),
  { maxLength: 30 },
);

// Feature: laptop-migration-toolkit, Property 13: Settings Discovery lists only recently modified folders
// **Validates: Requirements 5.3**
describe('Feature: laptop-migration-toolkit, Property 13: Settings Discovery lists only recently modified folders', () => {
  it('returns exactly the directories modified after the install date, in order, unverified', () => {
    fc.assert(
      fc.property(instantArb, dirsArb, (installDate, dirs: DirInfo[]) => {
        const out = discoverCandidates({ name: 'App', installDate }, dirs);
        const expected = dirs.filter((d) => Date.parse(d.modified) > Date.parse(installDate));
        expect(out.map((c) => [c.path, c.modified])).toEqual(expected.map((d) => [d.path, d.modified]));
        expect(out.every((c) => c.verified === false)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it('returns nothing when the app has no install date', () => {
    fc.assert(
      fc.property(dirsArb, (dirs) => {
        expect(discoverCandidates({ name: 'App' }, dirs)).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });

  it('excludes a directory modified exactly at the install date', () => {
    fc.assert(
      fc.property(instantArb, fc.string({ minLength: 1 }), (installDate, path) => {
        expect(discoverCandidates({ name: 'App', installDate }, [{ path, modified: installDate }])).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});
