import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classifyPeripheral, type InternalIdRule } from '../../src/core/peripherals.js';
import type { Peripheral } from '../../src/core/types.js';

// Feature: laptop-migration-toolkit, Property 16: Peripheral classes are exclusive
// **Validates: Requirements 8.2, 8.3**

// Small alphabet so random rules collide with random peripherals often.
const hex = fc.stringMatching(/^[0-9a-fA-F]{1,2}$/);
const nameWord = fc.stringMatching(/^[a-cA-C ]{1,3}$/);
const caseSwap = (s: string, flips: boolean[]): string =>
  [...s].map((c, i) => (flips[i % flips.length] ? c.toUpperCase() : c.toLowerCase())).join('');

const peripheralArb: fc.Arbitrary<Peripheral> = fc.record(
  {
    id: fc.string({ minLength: 1, maxLength: 8 }),
    name: fc.stringMatching(/^[a-cA-C ]{0,8}$/),
    bus: fc.constantFrom('usb' as const, 'bluetooth' as const),
    vendorId: hex,
    productId: hex,
    instanceId: fc.string({ maxLength: 8 }),
  },
  { requiredKeys: ['id', 'name', 'bus', 'instanceId'] },
);

/** Rule with at least one identifying field set. */
const ruleArb: fc.Arbitrary<InternalIdRule> = fc
  .record(
    { vendorId: hex, productId: hex, namePattern: nameWord },
    { requiredKeys: [] },
  )
  .filter((r) => r.vendorId !== undefined || r.productId !== undefined || r.namePattern !== undefined);

const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Independent oracle: a rule matches iff every field it sets matches, case-insensitively. */
function oracleMatches(p: Peripheral, r: InternalIdRule): boolean {
  if (r.vendorId !== undefined && !(p.vendorId !== undefined && eq(r.vendorId, p.vendorId))) return false;
  if (r.productId !== undefined && !(p.productId !== undefined && eq(r.productId, p.productId))) return false;
  if (r.namePattern !== undefined && !p.name.toLowerCase().includes(r.namePattern.toLowerCase())) return false;
  return true;
}

describe('Property 16: Peripheral classes are exclusive', () => {
  it('returns internal iff some internal rule fully matches, personal otherwise', () => {
    fc.assert(
      fc.property(peripheralArb, fc.array(ruleArb, { maxLength: 6 }), (p, rules) => {
        const expected = rules.some((r) => oracleMatches(p, r)) ? 'internal' : 'personal';
        const actual = classifyPeripheral(p, rules);
        expect(['internal', 'personal']).toContain(actual);
        expect(actual).toBe(expected);
      }),
      { numRuns: 300 },
    );
  });

  it('a rule derived from the peripheral (any case) always classifies it internal', () => {
    fc.assert(
      fc.property(
        peripheralArb.filter((p) => p.vendorId !== undefined && p.productId !== undefined),
        fc.array(fc.boolean(), { minLength: 1, maxLength: 4 }),
        fc.array(ruleArb, { maxLength: 3 }),
        (p, flips, others) => {
          const rule: InternalIdRule = {
            vendorId: caseSwap(p.vendorId!, flips),
            productId: caseSwap(p.productId!, flips),
          };
          expect(classifyPeripheral(p, [...others, rule])).toBe('internal');
        },
      ),
      { numRuns: 100 },
    );
  });

  it('with no rules every peripheral is personal', () => {
    fc.assert(
      fc.property(peripheralArb, (p) => {
        expect(classifyPeripheral(p, [])).toBe('personal');
      }),
      { numRuns: 100 },
    );
  });
});
