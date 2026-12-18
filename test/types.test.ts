import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  ManifestSchema,
  MigrationItemSchema,
  PeripheralSchema,
  RepoInfoSchema,
  RestoreStepSchema,
  SecretEntrySchema,
} from '../src/core/types.js';
import {
  manifestArb,
  migrationItemArb,
  peripheralArb,
  repoInfoArb,
  restoreStepArb,
  secretEntryArb,
} from './arbitraries/index.js';

const runs = { numRuns: 100 };

describe('shared schemas', () => {
  it('accepts generated values and preserves them', () => {
    fc.assert(fc.property(manifestArb, (m) => {
      expect(ManifestSchema.parse(m)).toEqual(m);
    }), runs);
    fc.assert(fc.property(migrationItemArb, (v) => {
      expect(MigrationItemSchema.parse(v)).toEqual(v);
    }), runs);
    fc.assert(fc.property(restoreStepArb, (v) => {
      expect(RestoreStepSchema.parse(v)).toEqual(v);
    }), runs);
    fc.assert(fc.property(peripheralArb, (v) => {
      expect(PeripheralSchema.parse(v)).toEqual(v);
    }), runs);
    fc.assert(fc.property(repoInfoArb, (v) => {
      expect(RepoInfoSchema.parse(v)).toEqual(v);
    }), runs);
    fc.assert(fc.property(secretEntryArb, (v) => {
      expect(SecretEntrySchema.parse(v)).toEqual(v);
    }), runs);
  });

  it('rejects an unknown disposition with its field path', () => {
    const result = ManifestSchema.safeParse({
      schemaVersion: 1,
      createdAt: '2024-01-01T00:00:00.000Z',
      sourceDevice: { name: 'a', os: 'b', osBuild: 'c' },
      items: [],
      overrides: { x: { disposition: 'Bogus' } },
      coverageDecisions: {},
      collectorReport: [],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['overrides', 'x', 'disposition']);
    }
  });
});
