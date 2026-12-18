import fc from 'fast-check';
import {
  CATEGORIES,
  COVERAGE_DECISIONS,
  CURRENT_SCHEMA_VERSION,
  DISPOSITIONS,
  VERSION_POLICIES,
  type Category,
  type CollectorReportEntry,
  type CoverageDecision,
  type Disposition,
  type FolderInfo,
  type Manifest,
  type MigrationItem,
  type Override,
  type Peripheral,
  type RepoInfo,
  type RestoreStep,
  type SecretEntry,
  type SecretRef,
  type VersionPolicy,
} from '../../src/core/types.js';

const text = fc.string({ maxLength: 20 });
// __proto__ is excluded: as an object key it is dropped by JSON parsing round-trips, which is not what these tests probe.
const word = fc.stringMatching(/^[A-Za-z0-9._-]{1,12}$/).filter((w) => w !== '__proto__');
const isoDate = fc
  .date({ min: new Date('2000-01-01T00:00:00Z'), max: new Date('2100-01-01T00:00:00Z'), noInvalidDate: true })
  .map((d) => d.toISOString());

/** JSON-safe values (no undefined, NaN, -0, or __proto__ keys) so round trips are exact. */
const jsonValue: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  value: fc.oneof(
    { depthSize: 'small', maxDepth: 2 },
    fc.constant(null),
    fc.boolean(),
    fc.integer(),
    text,
    fc.array(tie('value'), { maxLength: 3 }),
    fc.dictionary(word, tie('value'), { maxKeys: 3 }),
  ),
})).value;

export const categoryArb: fc.Arbitrary<Category> = fc.constantFrom(...CATEGORIES);
export const dispositionArb: fc.Arbitrary<Disposition> = fc.constantFrom(...DISPOSITIONS);
export const versionPolicyArb: fc.Arbitrary<VersionPolicy> = fc.constantFrom(...VERSION_POLICIES);
export const coverageDecisionArb: fc.Arbitrary<CoverageDecision> = fc.constantFrom(...COVERAGE_DECISIONS);

export const secretRefArb: fc.Arbitrary<SecretRef> = fc.record({
  name: word,
  type: word,
  sourcePath: text,
});

export const secretEntryArb: fc.Arbitrary<SecretEntry> = fc.record({
  name: word,
  type: word,
  sourcePath: text,
  value: fc.string({ minLength: 8, maxLength: 40 }),
});

export const migrationItemArb: fc.Arbitrary<MigrationItem> = fc.record(
  {
    id: word,
    kind: word,
    category: categoryArb,
    name: text,
    source: fc.array(word, { maxLength: 3 }),
    installedVersion: word,
    availableVersion: word,
    lastLaunched: isoDate,
    settingsSafe: fc.boolean(),
    peripheralClass: fc.constantFrom('internal', 'personal'),
    secretRef: secretRefArb,
    dependsOn: fc.array(word, { maxLength: 3 }),
    details: fc.dictionary(word, jsonValue, { maxKeys: 4 }),
  },
  {
    requiredKeys: ['id', 'kind', 'category', 'name', 'source', 'details'],
  },
) as fc.Arbitrary<MigrationItem>;

export const overrideArb: fc.Arbitrary<Override> = fc.record(
  { disposition: dispositionArb, versionPolicy: versionPolicyArb },
  { requiredKeys: ['disposition'] },
);

export const collectorReportEntryArb: fc.Arbitrary<CollectorReportEntry> = fc.record(
  {
    id: word,
    status: fc.constantFrom('ok', 'failed', 'partial'),
    count: fc.nat({ max: 1000 }),
    durationMs: fc.nat({ max: 600000 }),
    error: text,
    warning: text,
  },
  { requiredKeys: ['id', 'status', 'count', 'durationMs'] },
);

export const manifestArb: fc.Arbitrary<Manifest> = fc.record({
  schemaVersion: fc.constant(CURRENT_SCHEMA_VERSION),
  createdAt: isoDate,
  sourceDevice: fc.record({ name: word, os: word, osBuild: word }),
  items: fc.array(migrationItemArb, { maxLength: 6 }),
  overrides: fc.dictionary(word, overrideArb, { maxKeys: 4 }),
  coverageDecisions: fc.dictionary(word, coverageDecisionArb, { maxKeys: 4 }),
  collectorReport: fc.array(collectorReportEntryArb, { maxLength: 4 }),
});

export const restoreStepArb: fc.Arbitrary<RestoreStep> = fc.record(
  {
    id: word,
    itemId: word,
    dependsOn: fc.array(word, { maxLength: 3 }),
    automated: fc.boolean(),
    requiresAdmin: fc.boolean(),
    command: fc.string({ minLength: 1, maxLength: 40 }),
    versionPolicy: versionPolicyArb,
  },
  { requiredKeys: ['id', 'itemId', 'dependsOn', 'automated', 'requiresAdmin', 'command'] },
);

export const peripheralArb: fc.Arbitrary<Peripheral> = fc.record(
  {
    id: word,
    name: text,
    bus: fc.constantFrom('usb', 'bluetooth'),
    vendorId: fc.stringMatching(/^[0-9A-F]{4}$/),
    productId: fc.stringMatching(/^[0-9A-F]{4}$/),
    instanceId: word,
  },
  { requiredKeys: ['id', 'name', 'bus', 'instanceId'] },
) as fc.Arbitrary<Peripheral>;

export const repoInfoArb: fc.Arbitrary<RepoInfo> = fc.record(
  {
    path: text,
    remote: word,
    dirty: fc.boolean(),
    unpushedCommits: fc.nat({ max: 20 }),
    stashes: fc.nat({ max: 5 }),
  },
  { requiredKeys: ['path', 'dirty', 'unpushedCommits', 'stashes'] },
);

export const folderInfoArb: fc.Arbitrary<FolderInfo> = fc.record(
  { path: text, sizeBytes: fc.nat() },
  { requiredKeys: ['path'] },
);
