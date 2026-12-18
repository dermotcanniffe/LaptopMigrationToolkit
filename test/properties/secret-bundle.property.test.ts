import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { BundleAuthError, openBundle, sealBundle } from '../../src/core/secrets.js';
import { secretEntryArb } from '../arbitraries/index.js';

// scrypt (N=2^15) runs three times per iteration, so allow a generous timeout.
const TIMEOUT_MS = 600_000;

const passphrasePairArb = fc
  .tuple(fc.string({ minLength: 1, maxLength: 30 }), fc.string({ minLength: 1, maxLength: 30 }))
  .filter(([a, b]) => a.normalize('NFKC') !== b.normalize('NFKC'));

describe('Secret Bundle properties', () => {
  // Feature: laptop-migration-toolkit, Property 5: Secret Bundle round trip and authentication
  // **Validates: Requirements 6.3, 6.5**
  it(
    'Feature: laptop-migration-toolkit, Property 5: Secret Bundle round trip and authentication',
    () => {
      fc.assert(
        fc.property(fc.array(secretEntryArb, { maxLength: 5 }), passphrasePairArb, (entries, [pass, wrong]) => {
          const sealed = sealBundle(entries, pass);

          // Round trip equality.
          expect(openBundle(sealed, pass)).toEqual(entries);

          // Sealed bytes contain no entry value.
          const buf = Buffer.from(sealed);
          for (const e of entries) {
            expect(buf.includes(Buffer.from(e.value, 'utf8'))).toBe(false);
          }

          // Wrong passphrase throws BundleAuthError and returns no entries.
          let result: unknown;
          let thrown: unknown;
          try {
            result = openBundle(sealed, wrong);
          } catch (err) {
            thrown = err;
          }
          expect(thrown).toBeInstanceOf(BundleAuthError);
          expect(result).toBeUndefined();
        }),
        { numRuns: 100 },
      );
    },
    TIMEOUT_MS,
  );
});
