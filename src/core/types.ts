import { z } from 'zod';

export const CATEGORIES = [
  'Packages',
  'Applications',
  'ApplicationSettings',
  'WindowsSettings',
  'Network',
  'Peripherals',
  'DeveloperEnvironment',
  'DataLocations',
  'Secrets',
] as const;
export const DISPOSITIONS = ['Migrate', 'ReinstallFresh', 'Skip', 'Manual'] as const;
export const VERSION_POLICIES = ['same', 'latest', 'skip'] as const;
export const COVERAGE_DECISIONS = ['Migrate', 'Skip', 'BackedUpElsewhere'] as const;

export const CategorySchema = z.enum(CATEGORIES);
export const DispositionSchema = z.enum(DISPOSITIONS);
export const VersionPolicySchema = z.enum(VERSION_POLICIES);
export const CoverageDecisionSchema = z.enum(COVERAGE_DECISIONS);

export type Category = z.infer<typeof CategorySchema>;
export type Disposition = z.infer<typeof DispositionSchema>;
export type VersionPolicy = z.infer<typeof VersionPolicySchema>;
export type CoverageDecision = z.infer<typeof CoverageDecisionSchema>;

/** Reference to a Secret. Never holds the Secret value. */
export const SecretRefSchema = z.object({
  name: z.string(),
  type: z.string(),
  sourcePath: z.string(),
});
export type SecretRef = z.infer<typeof SecretRefSchema>;

/** A Secret value as stored in the Secret Bundle only. */
export const SecretEntrySchema = SecretRefSchema.extend({ value: z.string() });
export type SecretEntry = z.infer<typeof SecretEntrySchema>;

export const PeripheralClassSchema = z.enum(['internal', 'personal']);
export type PeripheralClass = z.infer<typeof PeripheralClassSchema>;

export const MigrationItemSchema = z.object({
  id: z.string(),
  kind: z.string(),
  category: CategorySchema,
  name: z.string(),
  source: z.array(z.string()),
  installedVersion: z.string().optional(),
  availableVersion: z.string().optional(),
  lastLaunched: z.string().optional(),
  settingsSafe: z.boolean().optional(),
  peripheralClass: PeripheralClassSchema.optional(),
  secretRef: SecretRefSchema.optional(),
  dependsOn: z.array(z.string()).optional(),
  details: z.record(z.string(), z.unknown()),
});
export type MigrationItem = z.infer<typeof MigrationItemSchema>;

export const OverrideSchema = z.object({
  disposition: DispositionSchema,
  versionPolicy: VersionPolicySchema.optional(),
});
export type Override = z.infer<typeof OverrideSchema>;
export type OverrideMap = Record<string, Override>;

export const CollectorReportEntrySchema = z.object({
  id: z.string(),
  status: z.string(),
  count: z.number().int().nonnegative(),
  durationMs: z.number().nonnegative(),
  error: z.string().optional(),
  warning: z.string().optional(),
});
export type CollectorReportEntry = z.infer<typeof CollectorReportEntrySchema>;

export const CURRENT_SCHEMA_VERSION = 1;

export const ManifestSchema = z.object({
  schemaVersion: z.number().int().positive(),
  createdAt: z.string(),
  sourceDevice: z.object({ name: z.string(), os: z.string(), osBuild: z.string() }),
  items: z.array(MigrationItemSchema),
  overrides: z.record(z.string(), OverrideSchema),
  coverageDecisions: z.record(z.string(), CoverageDecisionSchema),
  collectorReport: z.array(CollectorReportEntrySchema),
});
export type Manifest = z.infer<typeof ManifestSchema>;

export const RestoreStepSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  dependsOn: z.array(z.string()),
  automated: z.boolean(),
  requiresAdmin: z.boolean(),
  command: z.string(),
  versionPolicy: VersionPolicySchema.optional(),
});
export type RestoreStep = z.infer<typeof RestoreStepSchema>;

export const ChecklistEntrySchema = z.object({
  itemId: z.string(),
  instructions: z.string(),
});
export type ChecklistEntry = z.infer<typeof ChecklistEntrySchema>;

export const PeripheralSchema = z.object({
  id: z.string(),
  name: z.string(),
  bus: z.enum(['usb', 'bluetooth']),
  vendorId: z.string().optional(),
  productId: z.string().optional(),
  instanceId: z.string(),
});
export type Peripheral = z.infer<typeof PeripheralSchema>;

export const RepoInfoSchema = z.object({
  path: z.string(),
  remote: z.string().optional(),
  dirty: z.boolean(),
  unpushedCommits: z.number().int().nonnegative(),
  stashes: z.number().int().nonnegative(),
});
export type RepoInfo = z.infer<typeof RepoInfoSchema>;

export const FolderInfoSchema = z.object({
  path: z.string(),
  sizeBytes: z.number().int().nonnegative().optional(),
});
export type FolderInfo = z.infer<typeof FolderInfoSchema>;

export const RiskFlagSchema = z.enum(['dirty', 'unpushed', 'stash', 'noRemote']);
export type RiskFlag = z.infer<typeof RiskFlagSchema>;

export const ImprovementFlagSchema = z.object({
  itemId: z.string(),
  kind: z.enum(['newerVersion', 'multiSource', 'unused']),
});
export type ImprovementFlag = z.infer<typeof ImprovementFlagSchema>;

export const ProposalSchema = z.object({
  itemId: z.string(),
  disposition: DispositionSchema,
  rationale: z.string().min(1),
});
export type Proposal = z.infer<typeof ProposalSchema>;
