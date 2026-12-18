import { CURRENT_SCHEMA_VERSION, ManifestSchema, type Manifest } from './types.js';

/** One invalid field in a Manifest. `path` is dot/bracket notation, e.g. `items[2].category`. */
export interface ManifestIssue {
  path: string;
  message: string;
}

/** Thrown when a Manifest is not valid JSON or fails schema validation. Nothing is loaded. */
export class ManifestError extends Error {
  readonly issues: ManifestIssue[];
  constructor(issues: ManifestIssue[]) {
    super(
      `Invalid Manifest: ${issues.map((i) => `${i.path || '(root)'}: ${i.message}`).join('; ')}`,
    );
    this.name = 'ManifestError';
    this.issues = issues;
  }
}

/** Thrown when a Manifest's schema version is newer than this Toolkit supports. */
export class ManifestVersionError extends Error {
  readonly manifestVersion: number;
  readonly supportedVersion: number;
  constructor(manifestVersion: number, supportedVersion: number) {
    super(
      `Manifest schema version ${manifestVersion} is newer than the supported version ${supportedVersion}. ` +
        `Use a Toolkit release that supports schema version ${manifestVersion} or later.`,
    );
    this.name = 'ManifestVersionError';
    this.manifestVersion = manifestVersion;
    this.supportedVersion = supportedVersion;
  }
}

type Migration = (manifest: Record<string, unknown>) => Record<string, unknown>;

/**
 * Migration chain. Entry `n` upgrades a schema version n document to version n + 1.
 * Add an entry here whenever CURRENT_SCHEMA_VERSION is raised.
 */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

function formatPath(path: ReadonlyArray<string | number>): string {
  let out = '';
  for (const seg of path) {
    out += typeof seg === 'number' ? `[${seg}]` : out ? `.${seg}` : seg;
  }
  return out;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v !== undefined) out[key] = sortKeys(v);
    }
    return out;
  }
  return value;
}

/** Validate against the current schema. Throws ManifestError listing every invalid field path. */
export function validate(value: unknown): Manifest {
  const result = ManifestSchema.safeParse(value);
  if (!result.success) {
    throw new ManifestError(
      result.error.issues.map((i) => ({ path: formatPath(i.path), message: i.message })),
    );
  }
  return result.data;
}

/** Stable output: keys sorted recursively, 2-space indent, LF line endings, trailing newline. */
export function serialize(m: Manifest): string {
  const checked = validate(m);
  return JSON.stringify(sortKeys(checked), null, 2) + '\n';
}

/** Parse, migrate older schemas in memory, and validate. Throws ManifestError or ManifestVersionError. */
export function parse(
  text: string,
  /** Test seam: override the migration chain and target version. Defaults to the real ones. */
  options: {
    migrations?: Readonly<Record<number, Migration>>;
    currentVersion?: number;
  } = {},
): Manifest {
  const migrations = options.migrations ?? MIGRATIONS;
  const currentVersion = options.currentVersion ?? CURRENT_SCHEMA_VERSION;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new ManifestError([{ path: '', message: `Not valid JSON: ${(e as Error).message}` }]);
  }
  if (!isRecord(raw)) {
    throw new ManifestError([{ path: '', message: 'Expected an object' }]);
  }
  const version = raw['schemaVersion'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new ManifestError([
      { path: 'schemaVersion', message: 'Expected a positive integer schema version' },
    ]);
  }
  if (version > currentVersion) {
    throw new ManifestVersionError(version, currentVersion);
  }
  let doc: Record<string, unknown> = raw;
  for (let v = version; v < currentVersion; v++) {
    const step = migrations[v];
    if (!step) {
      throw new ManifestError([
        { path: 'schemaVersion', message: `No migration from schema version ${v}` },
      ]);
    }
    doc = { ...step(doc), schemaVersion: v + 1 };
  }
  return validate(doc);
}
