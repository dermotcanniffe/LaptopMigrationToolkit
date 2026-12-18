import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  catalogItems,
  type CatalogEntry,
  type CatalogLocation,
  type InstalledApp,
  type SettingsCatalog,
} from '../../src/core/settingsCatalog.js';

// Feature: laptop-migration-toolkit, Property 12: Catalog creates items only for existing locations
// **Validates: Requirements 5.2**

const NUM_RUNS = 200;

const nameArb = fc.stringMatching(/^[A-Za-z][A-Za-z0-9]{0,7}$/);
const appArb: fc.Arbitrary<InstalledApp> = nameArb.map((name) => ({ name }));

// Locations are unique-ish strings; registry keys and paths are distinguished by prefix.
const pathArb = fc.stringMatching(/^[a-z0-9]{1,6}$/).map((s) => `C:\\Users\\x\\${s}`);
const regArb = fc.stringMatching(/^[a-z0-9]{1,6}$/).map((s) => `HKCU:\\Software\\${s}`);

const locationArb: fc.Arbitrary<CatalogLocation> = fc.oneof(
  fc.record({ path: pathArb, safeToCopy: fc.boolean() }),
  fc.record({ registryKey: regArb, safeToCopy: fc.boolean() }),
);

/** Entry regex is either a literal name (case-varied), a prefix pattern, or something never matching. */
const entryArb = (names: string[]): fc.Arbitrary<CatalogEntry> =>
  fc.record({
    app: nameArb,
    match: fc.oneof(
      fc.constantFrom(...names).map((n) => `^${n}$`),
      fc.constantFrom(...names).map((n) => n.slice(0, 2)),
      fc.constant('^zz-never-matches-zz$'),
    ),
    locations: fc.array(locationArb, { maxLength: 4 }),
  });

const scenarioArb = fc
  .array(appArb, { minLength: 1, maxLength: 5 })
  .chain((apps) =>
    fc
      .tuple(
        fc.array(entryArb(apps.map((a) => a.name)), { maxLength: 5 }),
        fc.nat(),
      )
      .map(([entries, seed]) => ({ apps, catalog: { entries } as SettingsCatalog, seed })),
  )
  .chain(({ apps, catalog, seed }) => {
    const all = catalog.entries.flatMap((e) => e.locations.map((l) => (l.path ?? l.registryKey) as string));
    return fc
      .subarray([...new Set(all)])
      .map((existing) => ({ apps, catalog, seed, existing: new Set(existing) }));
  });

function key(app: string, where: string): string {
  return `${app}|${where}`.toLowerCase();
}

describe('Property 12: Catalog creates items only for existing locations', () => {
  it('produces items exactly for catalogued locations of installed apps that exist', () => {
    fc.assert(
      fc.property(scenarioArb, ({ apps, catalog, existing }) => {
        const exists = (loc: string): boolean => existing.has(loc);

        // Independent oracle.
        const expected = new Set<string>();
        for (const entry of catalog.entries) {
          const re = new RegExp(entry.match, 'i');
          if (!apps.some((a) => re.test(a.name))) continue;
          for (const loc of entry.locations) {
            const where = (loc.path ?? loc.registryKey) as string;
            if (exists(where)) expected.add(key(entry.app, where));
          }
        }

        const items = catalogItems(apps, catalog, exists);
        const actual = items.map((i) => {
          const d = i.details as { app: string; path?: string; registryKey?: string };
          return key(d.app, (d.path ?? d.registryKey) as string);
        });

        expect(new Set(actual)).toEqual(expected);
        expect(actual.length).toBe(expected.size); // no duplicates
        for (const i of items) {
          expect(i.category).toBe('ApplicationSettings');
          const d = i.details as { path?: string; registryKey?: string };
          expect(exists((d.path ?? d.registryKey) as string)).toBe(true);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('produces no items when no location exists or no apps are installed', () => {
    fc.assert(
      fc.property(scenarioArb, ({ apps, catalog }) => {
        expect(catalogItems(apps, catalog, () => false)).toEqual([]);
        expect(catalogItems([], catalog, () => true)).toEqual([]);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
