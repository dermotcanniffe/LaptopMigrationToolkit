import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { flag, type MigrationItem } from '../../src/core/index.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const NOW_MIN = Date.parse('2000-01-01T00:00:00Z');
const NOW_MAX = Date.parse('2060-01-01T00:00:00Z');

/** Reference comparison over plain numeric dotted versions. Missing parts count as 0. */
function refCompare(a: number[], b: number[]): number {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

const versionPartsArb = fc.array(fc.integer({ min: 0, max: 30 }), { minLength: 1, maxLength: 4 });
const optVersionArb = fc.option(versionPartsArb, { nil: undefined });

// Ages in ms before "now": spread widely, and concentrated around the 180-day boundary.
const ageMsArb = fc.oneof(
  fc.integer({ min: -30 * MS_PER_DAY, max: 800 * MS_PER_DAY }),
  fc.integer({ min: -2, max: 2 }).map((d) => 180 * MS_PER_DAY + d),
  fc.integer({ min: -2, max: 2 }).map((d) => 180 * MS_PER_DAY + d * MS_PER_DAY),
);

const sourceArb = fc.array(fc.constantFrom('winget', 'choco', 'registry', 'store', 'npm'), {
  maxLength: 4,
});

describe('Improvement Flag properties', () => {
  // Feature: laptop-migration-toolkit, Property 10: Improvement Flags match their conditions
  // **Validates: Requirements 4.1, 4.2, 4.3**
  it('Feature: laptop-migration-toolkit, Property 10: Improvement Flags match their conditions', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: NOW_MIN, max: NOW_MAX }),
        optVersionArb,
        optVersionArb,
        sourceArb,
        fc.option(ageMsArb, { nil: undefined }),
        (nowMs, installed, available, source, ageMs) => {
          const now = new Date(nowMs);
          const lastLaunchedMs = ageMs === undefined ? undefined : nowMs - ageMs;
          const item: MigrationItem = {
            id: 'item-1',
            kind: 'package',
            category: 'Packages',
            name: 'Item',
            source,
            details: {},
            ...(installed ? { installedVersion: installed.join('.') } : {}),
            ...(available ? { availableVersion: available.join('.') } : {}),
            ...(lastLaunchedMs !== undefined
              ? { lastLaunched: new Date(lastLaunchedMs).toISOString() }
              : {}),
          };

          const kinds = flag([item], now).map((f) => f.kind);

          const expectNewer =
            installed !== undefined && available !== undefined && refCompare(available, installed) > 0;
          const expectMulti = source.length > 1;
          const expectUnused = ageMs !== undefined && ageMs > 180 * MS_PER_DAY;

          expect(kinds.includes('newerVersion')).toBe(expectNewer);
          expect(kinds.includes('multiSource')).toBe(expectMulti);
          expect(kinds.includes('unused')).toBe(expectUnused);
          expect(kinds.length).toBe(
            Number(expectNewer) + Number(expectMulti) + Number(expectUnused),
          );
        },
      ),
      { numRuns: 200 },
    );
  });
});
