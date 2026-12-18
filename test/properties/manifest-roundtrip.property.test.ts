import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../../src/core/manifest.js';
import { manifestArb } from '../arbitraries/index.js';

/** Rebuild a value with object keys inserted in reverse order, recursively. */
function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).reverse()) {
      out[key] = reverseKeys((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

describe('Feature: laptop-migration-toolkit, Property 1: Manifest round trip and stable serialization', () => {
  // **Validates: Requirements 2.1, 2.6, 2.7**
  it('parse(serialize(m)) equals m', () => {
    fc.assert(
      fc.property(manifestArb, (m) => {
        expect(parse(serialize(m))).toEqual(m);
      }),
      { numRuns: 100 },
    );
  });

  it('serialization is independent of key insertion order and is stable', () => {
    fc.assert(
      fc.property(manifestArb, (m) => {
        const reordered = reverseKeys(m) as typeof m;
        const text = serialize(m);
        expect(serialize(reordered)).toBe(text);
        expect(serialize(parse(text))).toBe(text);
        expect(text.endsWith('\n')).toBe(true);
        expect(text).not.toContain('\r');
      }),
      { numRuns: 100 },
    );
  });
});
