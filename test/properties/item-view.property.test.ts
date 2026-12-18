import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { countsByCategory, countsByDisposition, filterItems } from '../../src/core/itemView.js';
import {
  CATEGORIES,
  DISPOSITIONS,
  type Disposition,
  type ImprovementFlag,
  type MigrationItem,
} from '../../src/core/types.js';
import { categoryArb, dispositionArb } from '../arbitraries/index.js';

// Feature: laptop-migration-toolkit, Property 17: Dashboard aggregates and filters
// **Validates: Requirements 9.3, 9.5, 4.6**
const NUM_RUNS = 200;

// Small mixed-case alphabet so text needles frequently hit and case-insensitivity is exercised.
const wordArb = fc.stringMatching(/^[A-Za-z]{1,4}$/);
const textArb = fc.stringMatching(/^[A-Za-z ]{0,3}$/);
const flagKindArb = fc.constantFrom<ImprovementFlag['kind']>('newerVersion', 'multiSource', 'unused');

const itemsArb: fc.Arbitrary<MigrationItem[]> = fc
  .uniqueArray(
    fc.record({
      id: wordArb,
      kind: wordArb,
      category: categoryArb,
      name: wordArb,
      source: fc.array(wordArb, { maxLength: 3 }),
      details: fc.constant({}),
    }),
    { selector: (i) => i.id, maxLength: 25 },
  )
  .map((xs) => xs as MigrationItem[]);

const scenarioArb = itemsArb.chain((items) => {
  const ids = items.map((i) => i.id);
  const idArb = ids.length > 0 ? fc.constantFrom(...ids) : wordArb;
  return fc.record({
    items: fc.constant(items),
    // Partial map: items missing from it use the fallback Disposition.
    dispositions: fc.dictionary(idArb, dispositionArb),
    flags: fc.array(fc.record({ itemId: idArb, kind: flagKindArb }), { maxLength: 15 }),
    filter: fc.record(
      {
        category: categoryArb,
        disposition: dispositionArb,
        flag: flagKindArb,
        text: textArb,
      },
      { requiredKeys: [] },
    ),
  });
});

describe('Property 17: Dashboard aggregates and filters', () => {
  it('counts per Disposition and per Category each sum to the item count', () => {
    fc.assert(
      fc.property(scenarioArb, ({ items, dispositions }) => {
        const byDisp = countsByDisposition(items, dispositions);
        const byCat = countsByCategory(items);
        expect(Object.keys(byDisp).sort()).toEqual([...DISPOSITIONS].sort());
        expect(Object.keys(byCat).sort()).toEqual([...CATEGORIES].sort());
        expect(Object.values(byDisp).reduce((a, b) => a + b, 0)).toBe(items.length);
        expect(Object.values(byCat).reduce((a, b) => a + b, 0)).toBe(items.length);
        for (const c of CATEGORIES) {
          expect(byCat[c]).toBe(items.filter((i) => i.category === c).length);
        }
        for (const d of DISPOSITIONS) {
          const expected = items.filter((i) => (dispositions[i.id] ?? 'Manual') === d).length;
          expect(byDisp[d]).toBe(expected);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('filterItems returns exactly the items satisfying all given criteria', () => {
    fc.assert(
      fc.property(scenarioArb, ({ items, dispositions, flags, filter }) => {
        const needle = (filter.text ?? '').trim().toLowerCase();
        const reference = (item: MigrationItem): boolean => {
          if (filter.category !== undefined && item.category !== filter.category) return false;
          if (filter.disposition !== undefined) {
            const d: Disposition = dispositions[item.id] ?? 'Manual';
            if (d !== filter.disposition) return false;
          }
          if (filter.flag !== undefined) {
            if (!flags.some((f) => f.itemId === item.id && f.kind === filter.flag)) return false;
          }
          if (needle !== '') {
            const fields = [item.name, item.kind, ...item.source];
            if (!fields.some((f) => f.toLowerCase().includes(needle))) return false;
          }
          return true;
        };
        const expected = items.filter(reference);
        const actual = filterItems(items, dispositions, flags, filter);
        expect(actual.map((i) => i.id)).toEqual(expected.map((i) => i.id));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
