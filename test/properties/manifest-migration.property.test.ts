import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { parse, serialize, validate } from '../../src/core/manifest.js';
import { manifestArb } from '../arbitraries/index.js';

/**
 * Test migration chain: schema version n stored the items list under `itemsV{n}`.
 * Step n renames it to `itemsV{n+1}`; the step into the target version renames it to `items`.
 */
function buildChain(target: number): Record<number, (m: Record<string, unknown>) => Record<string, unknown>> {
  const chain: Record<number, (m: Record<string, unknown>) => Record<string, unknown>> = {};
  for (let n = 1; n < target; n++) {
    chain[n] = (m) => {
      const { [`itemsV${n}`]: legacy, ...rest } = m;
      const dest = n + 1 === target ? 'items' : `itemsV${n + 1}`;
      return { ...rest, [dest]: legacy };
    };
  }
  return chain;
}

describe('Feature: laptop-migration-toolkit, Property 3: Older schemas migrate to a valid current Manifest', () => {
  it('parse migrates any older-version Manifest to a valid current Manifest', () => {
    // **Validates: Requirements 2.4**
    fc.assert(
      fc.property(
        manifestArb,
        fc.integer({ min: 2, max: 6 }),
        fc.nat(),
        (manifest, target, pick) => {
          const from = 1 + (pick % (target - 1)); // 1 .. target-1
          const { items, ...rest } = manifest;
          const old = { ...rest, schemaVersion: from, [`itemsV${from}`]: items };
          const migrations = buildChain(target);

          const result = parse(JSON.stringify(old), { migrations, currentVersion: target });

          expect(() => validate(result)).not.toThrow();
          expect(result.schemaVersion).toBe(target);
          expect(result.items).toEqual(items);
          expect(Object.keys(result)).not.toContain(`itemsV${from}`);
          // Round-trips as a valid current Manifest.
          expect(() => serialize(result)).not.toThrow();
        },
      ),
      { numRuns: 100 },
    );
  });
});
