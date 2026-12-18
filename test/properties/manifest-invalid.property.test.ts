import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { ManifestError, parse } from '../../src/core/manifest.js';
import type { Manifest } from '../../src/core/types.js';
import { manifestArb } from '../arbitraries/index.js';

type Seg = string | number;

function formatPath(path: readonly Seg[]): string {
  let out = '';
  for (const seg of path) out += typeof seg === 'number' ? `[${seg}]` : out ? `.${seg}` : seg;
  return out;
}

/** Every required field path in a Manifest, as segment arrays. */
function requiredPaths(m: Manifest): Seg[][] {
  const paths: Seg[][] = [];
  for (const k of ['schemaVersion', 'createdAt', 'sourceDevice', 'items', 'overrides', 'coverageDecisions', 'collectorReport']) {
    paths.push([k]);
  }
  for (const k of ['name', 'os', 'osBuild']) paths.push(['sourceDevice', k]);
  m.items.forEach((_, i) => {
    for (const k of ['id', 'kind', 'category', 'name', 'source', 'details']) paths.push(['items', i, k]);
  });
  m.collectorReport.forEach((_, i) => {
    for (const k of ['id', 'status', 'count', 'durationMs']) paths.push(['collectorReport', i, k]);
  });
  for (const key of Object.keys(m.overrides)) paths.push(['overrides', key, 'disposition']);
  for (const key of Object.keys(m.coverageDecisions)) paths.push(['coverageDecisions', key]);
  return paths;
}

/** Mutate a deep clone: delete the field, or replace it with a value of the wrong type. */
function mutate(m: Manifest, path: Seg[], mode: 'remove' | 'wrong', wrong: unknown): unknown {
  const clone = JSON.parse(JSON.stringify(m)) as Record<string, unknown>;
  let node = clone as Record<Seg, unknown>;
  for (const seg of path.slice(0, -1)) node = node[seg] as Record<Seg, unknown>;
  const last = path[path.length - 1] as string | number;
  if (mode === 'remove') delete node[last];
  else node[last] = wrong;
  return clone;
}

describe('Manifest validation properties', () => {
  // Feature: laptop-migration-toolkit, Property 2: Invalid Manifests are rejected with field paths
  // **Validates: Requirements 2.2, 2.3**
  it('Feature: laptop-migration-toolkit, Property 2: Invalid Manifests are rejected with field paths', () => {
    fc.assert(
      fc.property(
        manifestArb,
        fc.nat(),
        fc.constantFrom<'remove' | 'wrong'>('remove', 'wrong'),
        // null and true are the wrong type for every required field in the schema
        fc.constantFrom<unknown>(null, true),
        (manifest, pick, mode, wrong) => {
          // Removing a coverageDecisions entry just shrinks a map, so it is only a wrong-type target.
          const candidates = requiredPaths(manifest).filter(
            (p) => !(mode === 'remove' && p[0] === 'coverageDecisions' && p.length === 2),
          );
          const path = candidates[pick % candidates.length]!;
          const text = JSON.stringify(mutate(manifest, path, mode, wrong));
          const expected = formatPath(path);

          let caught: unknown;
          try {
            parse(text);
          } catch (e) {
            caught = e;
          }
          expect(caught).toBeInstanceOf(ManifestError);
          const err = caught as ManifestError;
          expect(err.issues.map((i) => i.path)).toContain(expected);
          expect(err.message).toContain(expected);
        },
      ),
      { numRuns: 200 },
    );
  });
});
