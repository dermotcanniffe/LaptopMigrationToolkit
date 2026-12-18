import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildPlan, type Manifest, type MigrationItem } from '../../src/core/index.js';

// Kinds that classify as Migrate or ReinstallFresh and imply no tool-provider hints.
const KINDS = ['package', 'application', 'store-app', 'wifi', 'env-var', 'font', 'hosts', 'repo', 'folder'];

type Graph = { kinds: string[]; deps: number[][] }; // deps[i] = indexes item i depends on

const idOf = (i: number): string => `item-${i}`;

function toManifest(g: Graph): Manifest {
  const items: MigrationItem[] = g.kinds.map((kind, i) => ({
    id: idOf(i),
    kind,
    category: 'Packages',
    name: `thing-${i}`,
    source: [],
    details: {},
    dependsOn: g.deps[i]?.map(idOf),
  }));
  return {
    schemaVersion: 1,
    createdAt: '2025-01-01T00:00:00Z',
    sourceDevice: { name: 'a', os: 'Windows 11', osBuild: '1' },
    items,
    overrides: {},
    coverageDecisions: {},
    collectorReport: [],
  };
}

const kindsArb = (n: number): fc.Arbitrary<string[]> =>
  fc.array(fc.constantFrom(...KINDS), { minLength: n, maxLength: n });

// Acyclic: item i may only depend on items with a lower index of a random permutation.
const dagArb: fc.Arbitrary<Graph> = fc.integer({ min: 1, max: 12 }).chain((n) =>
  fc
    .tuple(
      kindsArb(n),
      fc.shuffledSubarray([...Array(n).keys()], { minLength: n, maxLength: n }),
      fc.array(fc.array(fc.nat(), { maxLength: 4 }), { minLength: n, maxLength: n }),
    )
    .map(([kinds, perm, picks]) => {
      const deps: number[][] = Array.from({ length: n }, () => []);
      for (let pos = 1; pos < n; pos++) {
        const node = perm[pos] as number;
        deps[node] = [...new Set((picks[pos] as number[]).map((p) => perm[p % pos] as number))];
      }
      return { kinds, deps };
    }),
);

// Cyclic: a DAG plus one injected cycle (possibly a self-loop) and extra random edges.
const cyclicArb: fc.Arbitrary<Graph> = fc.integer({ min: 1, max: 12 }).chain((n) =>
  fc
    .tuple(
      kindsArb(n),
      fc.uniqueArray(fc.nat({ max: n - 1 }), { minLength: 1, maxLength: n }),
      fc.array(fc.tuple(fc.nat({ max: n - 1 }), fc.nat({ max: n - 1 })), { maxLength: 10 }),
    )
    .map(([kinds, cycleNodes, extra]) => {
      const deps: number[][] = Array.from({ length: n }, () => []);
      cycleNodes.forEach((v, i) => deps[v]?.push(cycleNodes[(i + 1) % cycleNodes.length] as number));
      for (const [a, b] of extra) deps[a]?.push(b);
      return { kinds, deps: deps.map((d) => [...new Set(d)]) };
    }),
);

/** Reference: nodes that can reach themselves through at least one edge. */
function nodesOnCycles(g: Graph): string[] {
  const out: string[] = [];
  for (let s = 0; s < g.deps.length; s++) {
    const seen = new Set<number>();
    const todo = [...(g.deps[s] ?? [])];
    while (todo.length > 0) {
      const v = todo.pop() as number;
      if (seen.has(v)) continue;
      seen.add(v);
      todo.push(...(g.deps[v] ?? []));
    }
    if (seen.has(s)) out.push(idOf(s));
  }
  return out.sort();
}

describe('Feature: laptop-migration-toolkit, Property 19: Plan ordering and cycle detection', () => {
  it('orders every step after all of its dependencies for acyclic graphs', () => {
    fc.assert(
      fc.property(dagArb, (g) => {
        const r = buildPlan(toManifest(g));
        expect('cycle' in r).toBe(false);
        if ('cycle' in r) return;
        expect(r.steps).toHaveLength(g.kinds.length);
        const pos = new Map(r.steps.map((s, i) => [s.itemId, i]));
        expect(pos.size).toBe(g.kinds.length);
        g.deps.forEach((ds, i) => {
          for (const d of ds) {
            expect(pos.get(idOf(d)) as number).toBeLessThan(pos.get(idOf(i)) as number);
          }
        });
        for (const s of r.steps) {
          for (const dep of s.dependsOn) {
            expect(r.steps.findIndex((x) => x.id === dep)).toBeLessThan(r.steps.findIndex((x) => x.id === s.id));
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it('returns exactly the items on a cycle, and no steps, for cyclic graphs', () => {
    fc.assert(
      fc.property(cyclicArb, (g) => {
        const r = buildPlan(toManifest(g));
        expect('cycle' in r).toBe(true);
        if (!('cycle' in r)) return;
        expect('steps' in r).toBe(false);
        expect([...r.cycle].sort()).toEqual(nodesOnCycles(g));
        expect(r.cycle.length).toBeGreaterThan(0);
      }),
      { numRuns: 200 },
    );
  });
});
