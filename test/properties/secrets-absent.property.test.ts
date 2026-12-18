import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../../src/core/manifest.js';
import { redact, stripSecretValues } from '../../src/core/secrets.js';
import type { MigrationItem, SecretEntry } from '../../src/core/types.js';
import { manifestArb, migrationItemArb } from '../arbitraries/index.js';

// Feature: laptop-migration-toolkit, Property 4: Secret values never appear in Manifests or logs
// **Validates: Requirements 2.8, 6.2, 6.6**

const word = fc.stringMatching(/^[A-Za-z0-9._-]{1,12}$/);

/**
 * Secret values are at least 15 characters and wrapped in `SV<...>VS`. The `<` and `>` markers
 * keep them from colliding with JSON structure, key names, the `[REDACTED]` marker, or each other
 * (no secret can be a substring of another because every value is delimited and unique).
 */
const secretValueArb = fc.stringMatching(/^[A-Za-z0-9]{10,30}$/).map((s) => `SV<${s}>VS`);

const secretEntryArb: fc.Arbitrary<SecretEntry> = fc.record({
  name: word,
  type: word,
  sourcePath: fc.array(word, { minLength: 1, maxLength: 3 }).map((p) => `C:\\${p.join('\\')}`),
  value: secretValueArb,
});

const scenarioArb = fc
  .tuple(
    fc.uniqueArray(secretEntryArb, { minLength: 1, maxLength: 4, selector: (e) => e.value }),
    fc.array(migrationItemArb, { minLength: 1, maxLength: 4 }),
    manifestArb,
    fc.array(word, { minLength: 1, maxLength: 3 }),
    fc.nat(),
  )
  .map(([secrets, baseItems, base, pads, seed]) => {
    // Secret-bearing item per entry, with the value embedded in several places.
    const leaking: MigrationItem[] = secrets.map((s, i) => {
      const other = secrets[(i + seed) % secrets.length]!.value;
      return {
        id: `secret-${i}`,
        kind: 'secret',
        category: 'Secrets',
        name: `${s.name} ${s.value}`,
        source: [s.sourcePath, `via ${other}`],
        installedVersion: s.value,
        secretRef: { name: s.name, type: s.type, sourcePath: s.sourcePath },
        details: {
          raw: s.value,
          note: `${pads[0]} ${s.value} ${pads[0]}`,
          nested: { list: [`x=${s.value}`, 1, null, { deep: `${other}${s.value}` }] },
          [`key-${s.value}`]: true,
          twice: `${s.value}${s.value}`,
        },
      } as MigrationItem;
    });
    // Unrelated items that also mention a secret in a free-text detail (e.g. an env var).
    const plain = baseItems.map((it, i) => ({
      ...it,
      details: { ...it.details, envValue: `TOKEN=${secrets[i % secrets.length]!.value};` },
    }));
    return { secrets, items: [...leaking, ...plain], base };
  });

describe('Property 4: Secret values never appear in Manifests or logs', () => {
  it('serialized Manifest and redacted log text contain no Secret value; secretRef is kept', () => {
    fc.assert(
      fc.property(scenarioArb, ({ secrets, items, base }) => {
        const values = secrets.map((s) => s.value);
        const stripped = stripSecretValues(items, values);

        const manifestText = serialize({ ...base, items: stripped });
        for (const v of values) expect(manifestText).not.toContain(v);

        // The serialized Manifest still parses and keeps each secretRef intact.
        const reloaded = parse(manifestText);
        for (const s of secrets) {
          const ref = reloaded.items.find((i) => i.secretRef?.name === s.name && i.secretRef.sourcePath === s.sourcePath);
          expect(ref?.secretRef).toEqual({ name: s.name, type: s.type, sourcePath: s.sourcePath });
        }

        // Log lines that mention secrets are masked after redaction.
        const logText = JSON.stringify(items) + '\n' + values.map((v) => `ERROR failed with ${v}`).join('\n');
        const redacted = redact(logText, values);
        for (const v of values) expect(redacted).not.toContain(v);
      }),
      { numRuns: 100 },
    );
  });
});
