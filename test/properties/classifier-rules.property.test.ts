import { resolve } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classify, loadRules } from '../../src/core/classifier.js';
import { CATEGORIES, type MigrationItem } from '../../src/core/types.js';

// Feature: laptop-migration-toolkit, Property 8: Classification rules by item type
// **Validates: Requirements 3.4, 3.5, 3.6, 5.6, 8.7**

const rules = loadRules(resolve(process.cwd(), 'catalog/rules.yaml'));

const word = fc.stringMatching(/^[A-Za-z0-9]{1,12}$/);
const categoryArb = fc.constantFrom(...CATEGORIES);
const pick = (kinds: string[]) => fc.constantFrom(...kinds);

/** Kinds that are in no rule list, so the classifier falls through to "no restore action". */
const unknownKindArb = word
  .map((w) => `zz-${w}`)
  .filter(
    (k) =>
      ![...rules.reinstallKinds, ...rules.migrateKinds, ...rules.skipKinds, ...rules.manualKinds].includes(k),
  );

/** Clean details: no cache/temp flag, no cache-pattern path, no secret protection. */
const cleanDetailsArb = fc.record(
  { path: word.map((w) => `C:\\Users\\${w}\\data`), extra: word },
  { requiredKeys: [] },
);

function itemArb(
  kind: fc.Arbitrary<string>,
  overrides: Partial<{ [K in keyof MigrationItem]: fc.Arbitrary<MigrationItem[K]> }> = {},
): fc.Arbitrary<MigrationItem> {
  return fc
    .record({
      id: word,
      kind,
      category: categoryArb,
      name: word,
      source: fc.constant(['test']),
      settingsSafe: fc.constantFrom<boolean | undefined>(undefined, true),
      peripheralClass: fc.constantFrom<'personal' | undefined>(undefined, 'personal'),
      details: cleanDetailsArb as fc.Arbitrary<Record<string, unknown>>,
    })
    .chain((base) =>
      fc.record({
        ...Object.fromEntries(Object.entries(base).map(([k, v]) => [k, fc.constant(v)])),
        ...overrides,
      }),
    )
    .map((o) => {
      const item = o as unknown as MigrationItem;
      // Drop undefined optional keys so items look like parsed manifest data.
      return JSON.parse(JSON.stringify(item)) as MigrationItem;
    });
}

describe('Property 8: Classification rules by item type', () => {
  const opts = { numRuns: 150 };

  it('the real rule set has the kinds this test relies on', () => {
    expect(rules.reinstallKinds.length).toBeGreaterThan(0);
    expect(rules.migrateKinds.length).toBeGreaterThan(0);
    expect(rules.skipKinds.length).toBeGreaterThan(0);
  });

  it('package-installable kinds are proposed as ReinstallFresh', () => {
    fc.assert(
      fc.property(itemArb(pick(rules.reinstallKinds)), (item) => {
        const [p] = classify([item], rules);
        expect(p?.itemId).toBe(item.id);
        expect(p?.disposition).toBe('ReinstallFresh');
      }),
      opts,
    );
  });

  it('user-created settings and file kinds are proposed as Migrate', () => {
    fc.assert(
      fc.property(itemArb(pick(rules.migrateKinds)), (item) => {
        expect(classify([item], rules)[0]?.disposition).toBe('Migrate');
      }),
      opts,
    );
  });

  it('internal devices are proposed as Skip whatever their kind', () => {
    const kind = fc.oneof(
      pick(rules.reinstallKinds),
      pick(rules.migrateKinds),
      pick(rules.manualKinds),
      unknownKindArb,
    );
    fc.assert(
      fc.property(itemArb(kind, { peripheralClass: fc.constant('internal' as const) }), (item) => {
        expect(classify([item], rules)[0]?.disposition).toBe('Skip');
      }),
      opts,
    );
  });

  it('cache or temporary data is proposed as Skip', () => {
    const cacheDetails = fc.oneof(
      fc.constant({ cache: true }),
      fc.constant({ temporary: true }),
      word.map((w) => ({ path: `C:\\Users\\${w}\\Cache\\x` })),
      word.map((w) => ({ path: `C:/Users/${w}/tmp/x` })),
    ) as fc.Arbitrary<Record<string, unknown>>;
    const kind = fc.oneof(pick(rules.reinstallKinds), pick(rules.migrateKinds), unknownKindArb);
    fc.assert(
      fc.property(itemArb(kind, { details: cacheDetails }), (item) => {
        expect(classify([item], rules)[0]?.disposition).toBe('Skip');
      }),
      opts,
    );
  });

  it('kinds with no restore action are proposed as Manual with a rationale', () => {
    fc.assert(
      fc.property(itemArb(fc.oneof(pick(rules.manualKinds), unknownKindArb)), (item) => {
        const [p] = classify([item], rules);
        expect(p?.disposition).toBe('Manual');
        expect(p?.rationale.length).toBeGreaterThan(0);
      }),
      opts,
    );
  });

  it('settingsSafe=false is proposed as Manual with the reason in the rationale', () => {
    const kind = fc.oneof(
      pick(rules.reinstallKinds),
      pick(rules.migrateKinds),
      pick(rules.manualKinds),
      unknownKindArb,
    );
    const reasonArb = word.map((w) => `because-${w}`);
    fc.assert(
      fc.property(
        itemArb(kind, { settingsSafe: fc.constant(false) }),
        reasonArb,
        fc.constantFrom('reason', 'note'),
        fc.constantFrom<'internal' | 'personal' | undefined>(undefined, 'personal', 'internal'),
        (item, reason, key, pc) => {
          const withReason: MigrationItem = {
            ...item,
            details: { ...item.details, [key]: reason },
            ...(pc ? { peripheralClass: pc } : {}),
          };
          const [p] = classify([withReason], rules);
          expect(p?.disposition).toBe('Manual');
          expect(p?.rationale).toContain(reason);
        },
      ),
      opts,
    );
  });
});
