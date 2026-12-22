import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z, ZodError } from 'zod';
import { classify, effective, loadRules, resetOverride, setOverride, type RuleSet } from '../core/classifier.js';
import { recordCoverageDecision, repoRisk, totalFolderSize, uncoveredFolders } from '../core/coverage.js';
import { flag } from '../core/flags.js';
import {
  annotatePeripheralItem,
  classifyPeripheral,
  loadPeripheralCatalog,
  peripheralItems,
  type PeripheralCatalog,
  PeripheralAnnotationSchema,
  type InternalIdRule,
} from '../core/peripherals.js';
import {
  catalogItems,
  discoverCandidates,
  isCatalogued,
  loadSettingsCatalog,
  saveConfirmedCandidate,
  type SettingsCatalog,
} from '../core/settingsCatalog.js';
import { countsByCategory, countsByDisposition } from '../core/itemView.js';
import { ManifestError, ManifestVersionError, parse, serialize } from '../core/manifest.js';
import { buildPlan, DEFAULT_PLAN_RULES, type Plan } from '../core/plan.js';
import { BundleAuthError, openBundle, sealBundle, stripSecretValues, writeBundle } from '../core/secrets.js';
import {
  CoverageDecisionSchema,
  CURRENT_SCHEMA_VERSION,
  FolderInfoSchema,
  OverrideSchema,
  RepoInfoSchema,
  type Disposition,
  type FolderInfo,
  type ImprovementFlag,
  type Manifest,
  type MigrationItem,
  type Peripheral,
  type RepoInfo,
  type SecretEntry,
  type SecretRef,
} from '../core/types.js';
import { verify, type ChecklistState } from '../core/verify.js';
import { runCollectors, toCollectorReport, type CollectorDef, type CollectorProgress } from '../runner/collectorRunner.js';
import { execPowerShell, type ProcessExec } from '../runner/process.js';
import { defaultCollectors } from './collectors.js';
import { RunLogger } from './logger.js';
import { exportPayload } from './payload.js';
import {
  appDataRoots,
  collapseEnv,
  installedApps,
  isUnderAppData,
  listAppDataDirs,
  locationExists,
} from './settingsSupport.js';
import { detectPlatform, type PlatformStatus } from './platform.js';
import { createEngineRunner, type RestoreRunner } from './restoreAdapter.js';
import { newRunState, type RunState } from '../runner/restoreEngine.js';
import { readStatic } from './static.js';

/** The server binds to the loopback address only. There is no option to change it. */
export const LISTEN_HOST = '127.0.0.1';
export const DEFAULT_PORT = 3737;

export interface ServerOptions {
  /** Project root holding catalog/ and powershell/. Defaults to the nearest folder with package.json. */
  root?: string;
  /** Folder for run logs. Defaults to `<cwd>/logs`. */
  logDir?: string;
  /** Folder with the built UI. Defaults to `<cwd>/dist/ui`. Served only if it exists. */
  uiDir?: string;
  /** Where audits save the Manifest, and where the load route reads it by default. */
  manifestPath?: string;
  collectors?: CollectorDef[];
  exec?: ProcessExec;
  rules?: RuleSet;
  elevated?: boolean;
  platform?: PlatformStatus;
  now?: () => Date;
  /** Reads the value of a Secret for export. Return undefined when it cannot be read. */
  readSecret?: (ref: SecretRef) => string | undefined;
  restoreRunner?: RestoreRunner;
  /** Folder with decrypted payload files for Migrate steps. Defaults to <cwd>/payload. */
  payloadRoot?: string;
  /** Folder for run state, restore log, backups and the temporary decrypted secret file. Defaults to <cwd>/data. */
  dataDir?: string;
  /** Receives one line per Collector event, for the server console. */
  echo?: (line: string) => void;
}

export interface ProgressInfo {
  active: boolean;
  kind?: 'audit' | 'verify';
  total: number;
  /** Collectors finished so far. */
  done: number;
  current?: string;
  startedAt?: string;
  elapsedMs: number;
  finished: { id: string; status: string; count: number; durationMs: number }[];
}

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  return process.cwd();
}

function defaultReadSecret(ref: SecretRef): string | undefined {
  try {
    return readFileSync(ref.sourcePath, 'utf8');
  } catch {
    return undefined;
  }
}

const AuditBody = z.object({ collectors: z.array(z.string()).optional() }).default({});
const ExportBody = z.object({
  destinationPath: z.string().min(1),
  passphrase: z.string().min(1),
});
const RestoreBody = z
  .object({
    dryRun: z.boolean().default(true),
    allowAdmin: z.boolean().default(false),
    /** Folder with payload files for this run. Defaults to the server's payload folder. */
    payloadPath: z.string().min(1).optional(),
    /** Secret Bundle to decrypt for a real run, and its passphrase. */
    bundlePath: z.string().min(1).optional(),
    passphrase: z.string().min(1).optional(),
    /** Re-run only the steps of these items, whatever their earlier status (for example items Verify found missing). */
    onlyItemIds: z.array(z.string()).optional(),
  })
  .default({});
const PayloadBody = z.object({ destinationPath: z.string().min(1) });
const ConfirmBody = z.object({
  itemId: z.string().min(1),
  path: z.string().min(1),
  safeToCopy: z.boolean().default(false),
  note: z.string().optional(),
});
const VerifyBody = z
  .object({ checklist: z.record(z.string(), z.boolean()).default({}) })
  .default({});
const OverrideBody = z.union([z.object({ reset: z.literal(true) }), OverrideSchema]);
const PathBody = z.object({ path: z.string().min(1).optional() }).default({});
const DecisionBody = z.object({ path: z.string().min(1), decision: CoverageDecisionSchema });

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function buildServer(options: ServerOptions = {}): FastifyInstance {
  const app = Fastify({ logger: false });
  const root = options.root ?? findRoot();
  const logger = new RunLogger(options.logDir ?? join(process.cwd(), 'logs'));
  const uiDir = options.uiDir ?? join(process.cwd(), 'dist', 'ui');
  const collectors = options.collectors ?? defaultCollectors(root);
  const exec = options.exec ?? execPowerShell;
  const now = options.now ?? ((): Date => new Date());
  const readSecret = options.readSecret ?? defaultReadSecret;
  const dataDir = options.dataDir ?? join(process.cwd(), 'data');
  const restoreRunner =
    options.restoreRunner ??
    createEngineRunner({
      root,
      payloadRoot: options.payloadRoot ?? join(process.cwd(), 'payload'),
      dataDir,
      exec,
      secrets: () => logger.secretValues(),
    });
  const platform = options.platform ?? detectPlatform();

  let rules: RuleSet | undefined = options.rules;
  const getRules = (): RuleSet => {
    if (rules) return rules;
    const file = join(root, 'catalog', 'rules.yaml');
    rules = existsSync(file) ? loadRules(file) : DEFAULT_PLAN_RULES;
    return rules;
  };

  const state: {
    manifest?: Manifest;
    flags: ImprovementFlag[];
    plan?: Plan;
    runState?: RunState;
    paused: boolean;
    restoring: boolean;
  } = { flags: [], paused: false, restoring: false };

  let progress: { kind: 'audit' | 'verify'; total: number; current?: string; startedAt: number; endedAt?: number; finished: ProgressInfo['finished'] } | undefined;
  const echo = options.echo ?? ((): void => undefined);
  const collectorRun = (kind: 'audit' | 'verify') => {
    progress = { kind, total: 0, startedAt: Date.now(), finished: [] };
    const run = progress;
    return {
      elevated: options.elevated ?? false,
      onProgress: (e: CollectorProgress): void => {
        run.total = e.total;
        if (e.type === 'start') {
          run.current = e.id;
          echo(`[${kind}] (${e.index}/${e.total}) ${e.id} started`);
        } else {
          const r = e.result;
          run.current = undefined;
          run.finished.push({ id: r.id, status: r.status, count: r.items.length, durationMs: r.durationMs });
          echo(`[${kind}] (${e.index}/${e.total}) ${r.id}: ${r.status}, ${r.items.length} items, ${(r.durationMs / 1000).toFixed(1)} s`);
        }
      },
      finish: (): void => {
        run.endedAt = Date.now();
        run.current = undefined;
      },
    };
  };
  let peripheralCatalog: PeripheralCatalog | undefined;
  const getPeripheralCatalog = (): PeripheralCatalog => {
    if (peripheralCatalog) return peripheralCatalog;
    const file = join(root, 'catalog', 'peripherals.yaml');
    try {
      peripheralCatalog = existsSync(file)
        ? loadPeripheralCatalog(file)
        : { internalDevices: [], personalDevices: [] };
    } catch (e) {
      logger.log('warn', `Cannot load the Peripheral Catalog: ${errMessage(e)}`);
      peripheralCatalog = { internalDevices: [], personalDevices: [] };
    }
    return peripheralCatalog;
  };
  const getInternalRules = (): InternalIdRule[] => getPeripheralCatalog().internalDevices;
  /** Builds the Peripheral the catalog functions expect from a collected peripheral item. */
  const peripheralOf = (item: MigrationItem): Peripheral => {
    const bus = item.details['bus'] === 'bluetooth' ? 'bluetooth' : 'usb';
    const text = (k: string): string | undefined => {
      const v = item.details[k];
      return typeof v === 'string' && v !== '' ? v : undefined;
    };
    const vendorId = text('vendorId');
    const productId = text('productId');
    return {
      id: item.id,
      name: item.name,
      bus,
      instanceId: text('instanceId') ?? item.id,
      ...(vendorId ? { vendorId } : {}),
      ...(productId ? { productId } : {}),
    };
  };
  /** Sets peripheralClass on Peripheral items that lack it, so Internal Devices classify as Skip. */
  const classifyPeripherals = (items: MigrationItem[]): MigrationItem[] =>
    items.map((item) => {
      if (item.kind !== 'peripheral' || item.peripheralClass) return item;
      return { ...item, peripheralClass: classifyPeripheral(peripheralOf(item), getInternalRules()) };
    });
  /**
   * Adds companion software and settings items for Personal Peripherals that have a catalog entry (Req 8.5).
   * Several devices from one vendor share an entry, so each companion item is added once.
   */
  const addCompanionItems = (items: MigrationItem[]): MigrationItem[] => {
    const known = new Set(items.map((i) => i.id));
    const extra: MigrationItem[] = [];
    for (const item of items) {
      if (item.kind !== 'peripheral' || item.peripheralClass !== 'personal') continue;
      for (const c of peripheralItems(peripheralOf(item), getPeripheralCatalog())) {
        if (known.has(c.id)) continue;
        known.add(c.id);
        extra.push(c);
      }
    }
    return [...items, ...extra];
  };
  // ---- Settings Catalog (Req 5.2) and Settings Discovery (Req 5.3 to 5.5) ----
  const userCatalogDir = join(root, 'catalog.user');
  let settingsCatalog: SettingsCatalog | undefined;
  const getSettingsCatalog = (): SettingsCatalog => {
    if (settingsCatalog) return settingsCatalog;
    const file = join(root, 'catalog', 'settings.yaml');
    try {
      settingsCatalog = existsSync(file) ? loadSettingsCatalog(file, userCatalogDir) : { entries: [] };
    } catch (e) {
      logger.log('warn', `Cannot load the Settings Catalog: ${errMessage(e)}`);
      settingsCatalog = { entries: [] };
    }
    return settingsCatalog;
  };
  /** Adds one settings item per catalogued location that exists on this device. */
  const addSettingsItems = (items: MigrationItem[]): MigrationItem[] => {
    const known = new Set(items.map((i) => i.id));
    const extra = catalogItems(
      installedApps(items).map((a) => a.app),
      getSettingsCatalog(),
      (loc) => locationExists(loc),
    ).filter((i) => !known.has(i.id));
    return [...items, ...extra];
  };

  const setManifest = (m: Manifest): void => {
    state.manifest = { ...m, items: classifyPeripherals(m.items) };
    m = state.manifest;
    state.flags = flag(m.items, now());
    delete state.plan;
    delete state.runState;
  };
  const requireManifest = (): Manifest => {
    if (!state.manifest) throw httpError(409, 'No Manifest is loaded. Run an audit or load a Manifest first.');
    return state.manifest;
  };
  const saveManifest = (m: Manifest, path: string): string => {
    const target = resolve(path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, serialize(m), 'utf8');
    return target;
  };

  app.setErrorHandler((error, _req, reply) => {
    const status = (error as { statusCode?: number }).statusCode;
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: 'Invalid request',
        issues: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (error instanceof ManifestError) {
      return reply.code(400).send({ error: error.message, issues: error.issues });
    }
    if (error instanceof ManifestVersionError) {
      return reply.code(400).send({ error: error.message });
    }
    const code = status && status >= 400 && status < 500 ? status : 500;
    // Log the message only after redaction. The response never echoes request bodies.
    logger.log('error', `${_req.method} ${_req.url}: ${errMessage(error)}`);
    const details = (error as { details?: Record<string, unknown> }).details;
    return reply.code(code).send({ error: code === 500 ? 'Internal error. See the log.' : errMessage(error), ...(code === 500 ? {} : details) });
  });

  // ---- Status ----
  app.get('/api/status', async () => ({
    host: LISTEN_HOST,
    ...platform,
    manifestLoaded: state.manifest !== undefined,
    itemCount: state.manifest?.items.length ?? 0,
    restoring: state.restoring,
  }));

  app.get('/api/progress', async (): Promise<ProgressInfo> => {
    if (!progress) return { active: false, total: 0, done: 0, elapsedMs: 0, finished: [] };
    return {
      active: progress.endedAt === undefined,
      kind: progress.kind,
      total: progress.total,
      done: progress.finished.length,
      ...(progress.current ? { current: progress.current } : {}),
      startedAt: new Date(progress.startedAt).toISOString(),
      elapsedMs: (progress.endedAt ?? Date.now()) - progress.startedAt,
      finished: progress.finished,
    };
  });
  // ---- Audit ----
  app.post('/api/audit', async (req) => {
    const body = AuditBody.parse(req.body ?? {});
    logger.startRun('audit', now());
    if (platform.warning) logger.log('warn', platform.warning);
    const cr = collectorRun('audit');
    const results = await runCollectors(collectors, body.collectors, exec, cr).finally(cr.finish);
    for (const r of results) {
      logger.log(
        r.status === 'ok' ? 'info' : 'warn',
        `Collector ${r.id}: ${r.status}, ${r.items.length} items${r.error ? `, ${r.error}` : ''}${r.warning ? `, ${r.warning}` : ''}`,
      );
    }
    const items = addSettingsItems(
      addCompanionItems(
        classifyPeripherals(stripSecretValues(results.flatMap((r) => r.items), logger.secretValues())),
      ),
    );
    const manifest: Manifest = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdAt: now().toISOString(),
      sourceDevice: { name: hostname(), os: platform.platform, osBuild: platform.release },
      items,
      overrides: {},
      coverageDecisions: {},
      collectorReport: toCollectorReport(results),
    };
    setManifest(manifest);
    let savedTo: string | undefined;
    if (options.manifestPath) savedTo = saveManifest(manifest, options.manifestPath);
    logger.log('info', `Audit finished: ${items.length} items`);
    return {
      itemCount: items.length,
      collectorReport: manifest.collectorReport,
      warnings: [...(platform.warning ? [platform.warning] : []), ...results.flatMap((r) => (r.warning ? [r.warning] : []))],
      ...(savedTo ? { manifestPath: savedTo } : {}),
    };
  });

  // ---- Manifest load/save ----
  app.post('/api/manifest/load', async (req) => {
    const body = PathBody.parse(req.body ?? {});
    const path = body.path ?? options.manifestPath;
    if (!path) throw httpError(400, 'A Manifest path is required.');
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (e) {
      throw httpError(400, `Cannot read Manifest: ${errMessage(e)}`);
    }
    setManifest(parse(text));
    return { itemCount: state.manifest?.items.length ?? 0 };
  });

  app.post('/api/manifest/save', async (req) => {
    const m = requireManifest();
    const body = PathBody.parse(req.body ?? {});
    const path = body.path ?? options.manifestPath;
    if (!path) throw httpError(400, 'A Manifest path is required.');
    return { path: saveManifest(m, path) };
  });

  // ---- Inventory and overrides ----
  const inventory = (m: Manifest): unknown => {
    const proposals = classify(m.items, getRules());
    const byId = new Map(proposals.map((p) => [p.itemId, p]));
    const dispositions: Record<string, Disposition> = {};
    const planResult = buildPlan(m, getRules());
    const plan = 'cycle' in planResult ? undefined : planResult;
    const stepByItem = new Map((plan?.steps ?? []).map((s) => [s.itemId, s]));
    const checklistByItem = new Map((plan?.checklist ?? []).map((c) => [c.itemId, c.instructions]));
    const rows = m.items.map((item) => {
      const proposal = byId.get(item.id);
      const disposition = proposal ? effective(item, proposal, m.overrides) : 'Manual';
      dispositions[item.id] = disposition;
      return {
        item,
        proposal,
        disposition,
        override: m.overrides[item.id],
        flags: state.flags.filter((f) => f.itemId === item.id).map((f) => f.kind),
        step: stepByItem.get(item.id),
        checklist: checklistByItem.get(item.id),
      };
    });
    return {
      items: rows,
      counts: {
        byDisposition: countsByDisposition(m.items, dispositions),
        byCategory: countsByCategory(m.items),
      },
      collectorReport: m.collectorReport,
      ...(plan ? {} : { cycle: (planResult as { cycle: string[] }).cycle }),
    };
  };

  app.get('/api/inventory', async () => inventory(requireManifest()));

  app.patch<{ Params: { id: string } }>('/api/items/:id', async (req) => {
    const m = requireManifest();
    const { id } = req.params;
    if (!m.items.some((i) => i.id === id)) throw httpError(404, `Unknown item: ${id}`);
    const body = OverrideBody.parse(req.body);
    const overrides = 'reset' in body ? resetOverride(m.overrides, id) : setOverride(m.overrides, id, body);
    state.manifest = { ...m, overrides };
    delete state.plan;
    delete state.runState;
    return { id, override: overrides[id] ?? null };
  });

  // ---- Peripheral annotations ----
  app.patch<{ Params: { id: string } }>('/api/peripherals/:id/annotation', async (req) => {
    const m = requireManifest();
    const { id } = req.params;
    const target = m.items.find((i) => i.id === id);
    if (!target || target.kind !== 'peripheral') throw httpError(404, `Unknown peripheral: ${id}`);
    const body = PeripheralAnnotationSchema.parse(req.body);
    const annotation = Object.fromEntries(
      Object.entries(body).filter(([, v]) => v !== undefined && v !== ''),
    );
    const { disposition, ...data } = annotation as { disposition?: Disposition };
    const items = m.items.map((i) => (i.id === id ? annotatePeripheralItem(i, annotation) : i));
    const overrides = disposition ? setOverride(m.overrides, id, { disposition }) : m.overrides;
    state.manifest = { ...m, items, overrides };
    delete state.plan;
    delete state.runState;
    return { id, annotation: { ...data, ...(disposition ? { disposition } : {}) } };
  });

  // ---- Settings Discovery ----
  /** Installed applications that have an install date and no Settings Catalog entry. */
  const uncataloguedApps = (m: Manifest): { itemId: string; name: string; installDate: string }[] =>
    installedApps(m.items).flatMap(({ app, itemId }) =>
      app.installDate && !isCatalogued(app, getSettingsCatalog()) ? [{ itemId, name: app.name, installDate: app.installDate }] : [],
    );

  app.get('/api/settings/apps', async () => {
    const m = requireManifest();
    return { apps: uncataloguedApps(m) };
  });

  app.get<{ Querystring: { itemId?: string } }>('/api/settings/candidates', async (req) => {
    const m = requireManifest();
    const target = uncataloguedApps(m).find((a) => a.itemId === req.query.itemId);
    if (!target) throw httpError(404, 'Unknown application, or it already has a Settings Catalog entry.');
    const candidates = discoverCandidates({ name: target.name, installDate: target.installDate }, listAppDataDirs());
    return {
      app: target.name,
      installDate: target.installDate,
      verified: false,
      candidates: candidates.map((c) => ({ path: collapseEnv(c.path), modified: c.modified, verified: false })),
    };
  });

  app.post('/api/settings/confirm', async (req) => {
    const m = requireManifest();
    const body = ConfirmBody.parse(req.body);
    const target = uncataloguedApps(m).find((a) => a.itemId === body.itemId);
    if (!target) throw httpError(404, 'Unknown application, or it already has a Settings Catalog entry.');
    if (appDataRoots().length === 0 || !isUnderAppData(body.path)) {
      throw httpError(400, 'The location must be inside your AppData or Local AppData folder.');
    }
    if (!locationExists(body.path)) throw httpError(400, 'That location does not exist on this device.');
    const application = { name: target.name, installDate: target.installDate };
    saveConfirmedCandidate(userCatalogDir, application, { path: body.path }, {
      safeToCopy: body.safeToCopy,
      ...(body.note ? { note: body.note } : {}),
    });
    settingsCatalog = undefined;
    const known = new Set(m.items.map((i) => i.id));
    const added = catalogItems([application], getSettingsCatalog(), (loc) => locationExists(loc)).filter((i) => !known.has(i.id));
    state.manifest = { ...m, items: [...m.items, ...added] };
    state.flags = flag(state.manifest.items, now());
    delete state.plan;
    delete state.runState;
    logger.log('info', `Confirmed settings location for ${target.name}: ${body.path}`);
    return { added: added.map((i) => ({ id: i.id, name: i.name })), catalogFile: join(userCatalogDir, 'settings.user.yaml') };
  });

  // ---- Coverage ----
  const repoOf = (i: MigrationItem): RepoInfo | undefined => {
    const r = RepoInfoSchema.safeParse({ path: i.details['path'], ...i.details });
    return r.success ? r.data : undefined;
  };
  const folderOf = (i: MigrationItem): FolderInfo | undefined => {
    const r = FolderInfoSchema.safeParse({ path: i.details['path'], sizeBytes: i.details['sizeBytes'] });
    return r.success ? r.data : undefined;
  };

  app.get<{ Querystring: { driveRoot?: string } }>('/api/coverage', async (req) => {
    const m = requireManifest();
    const repos = m.items.filter((i) => i.kind === 'repo').flatMap((i) => repoOf(i) ?? []);
    const folders = m.items.filter((i) => i.kind === 'folder').flatMap((i) => folderOf(i) ?? []);
    const uncovered = uncoveredFolders(folders, repos, req.query.driveRoot ?? '');
    return {
      repos: repos.map((r) => ({ ...r, risk: repoRisk(r) })),
      uncovered,
      uncoveredSizeBytes: totalFolderSize(uncovered),
      decisions: m.coverageDecisions,
    };
  });

  app.post('/api/coverage/decision', async (req) => {
    const m = requireManifest();
    const body = DecisionBody.parse(req.body);
    state.manifest = recordCoverageDecision(m, body.path, body.decision);
    delete state.plan;
    delete state.runState;
    return { decisions: state.manifest.coverageDecisions };
  });

  // ---- Secrets export ----
  app.post('/api/secrets/export', async (req) => {
    const m = requireManifest();
    const body = ExportBody.parse(req.body);
    if (!isAbsolute(body.destinationPath)) throw httpError(400, 'destinationPath must be an absolute path.');
    const entries: SecretEntry[] = [];
    const skipped: string[] = [];
    for (const item of m.items) {
      const ref = item.secretRef;
      if (!ref) continue;
      const value = readSecret(ref);
      if (value === undefined) skipped.push(ref.name);
      else entries.push({ ...ref, value });
    }
    logger.addSecrets(entries.map((e) => e.value));
    logger.addSecrets([body.passphrase]);
    writeBundle(body.destinationPath, sealBundle(entries, body.passphrase));
    logger.log('info', `Exported ${entries.length} secrets to ${body.destinationPath}; skipped ${skipped.length}`);
    return { path: body.destinationPath, exported: entries.length, skipped };
  });

  // ---- Plan and restore ----
  const ensurePlan = (m: Manifest): Plan => {
    const result = buildPlan(m, getRules());
    if ('cycle' in result) throw httpError(409, `Dependency cycle among items: ${result.cycle.join(', ')}`, { cycle: result.cycle });
    state.plan = result;
    return result;
  };

  app.post('/api/plan', async () => ensurePlan(requireManifest()));

  app.post('/api/restore', async (req) => {
    const m = requireManifest();
    const body = RestoreBody.parse(req.body ?? {});
    if (state.restoring) throw httpError(409, 'A restore run is already in progress.');
    const fullPlan = state.plan ?? ensurePlan(m);
    let plan = fullPlan;
    let startState = state.runState ?? newRunState(fullPlan);
    if (body.onlyItemIds) {
      const wanted = new Set(body.onlyItemIds);
      const steps = fullPlan.steps.filter((s) => wanted.has(s.itemId));
      if (steps.length === 0) throw httpError(409, 'None of the selected items has a restore step.');
      // Only the selected steps run. Their earlier status is cleared so they run again.
      plan = { ...fullPlan, steps };
      startState = {
        ...startState,
        steps: { ...startState.steps, ...Object.fromEntries(steps.map((s) => [s.id, 'pending' as const])) },
      };
    }
    const adminSteps = plan.steps.filter((s) => s.requiresAdmin).map((s) => s.id);
    if (!body.dryRun && adminSteps.length > 0 && !body.allowAdmin) {
      throw httpError(409, 'Some steps need administrator rights. Confirm with allowAdmin to run them.', { adminSteps });
    }
    if (body.payloadPath && !isAbsolute(body.payloadPath)) throw httpError(400, 'payloadPath must be an absolute path.');
    if (body.bundlePath && !isAbsolute(body.bundlePath)) throw httpError(400, 'bundlePath must be an absolute path.');
    if (body.bundlePath && !body.passphrase) throw httpError(400, 'A passphrase is required to open the Secret Bundle.');
    const needsSecrets = plan.steps.some((s) => s.command.startsWith('Restore-Secret '));
    if (!body.dryRun && needsSecrets && !body.bundlePath) {
      throw httpError(409, 'The plan restores secrets. Provide the Secret Bundle path and its passphrase.');
    }

    // Decrypt only for a real run. The decrypted file exists only while the run is in progress.
    let secretPayloadPath: string | undefined;
    if (!body.dryRun && body.bundlePath && body.passphrase) {
      logger.addSecrets([body.passphrase]);
      let entries: SecretEntry[];
      try {
        entries = openBundle(new Uint8Array(readFileSync(body.bundlePath)), body.passphrase);
      } catch (e) {
        if (e instanceof BundleAuthError) throw httpError(400, e.message);
        throw httpError(400, `Cannot read the Secret Bundle: ${errMessage(e)}`);
      }
      logger.addSecrets(entries.map((e) => e.value));
      mkdirSync(dataDir, { recursive: true });
      secretPayloadPath = join(dataDir, `secret-payload-${randomBytes(8).toString('hex')}.json`);
      writeFileSync(secretPayloadPath, JSON.stringify(entries), { encoding: 'utf8', mode: 0o600 });
    }

    state.restoring = true;
    state.paused = false;
    logger.startRun(body.dryRun ? 'restore-dryrun' : 'restore', now());
    try {
      state.runState = await restoreRunner(
        plan,
        startState,
        {
          dryRun: body.dryRun,
          pause: () => state.paused,
          confirmAdmin: (steps) => (body.allowAdmin ? steps.map((s) => s.id) : []),
        },
        {
          ...(body.payloadPath ? { payloadRoot: body.payloadPath } : {}),
          ...(secretPayloadPath ? { secretPayloadPath } : {}),
        },
      );
      logger.log('info', `Restore ${body.dryRun ? 'dry run ' : ''}finished`);
      return { dryRun: body.dryRun, state: state.runState, paused: state.paused };
    } finally {
      state.restoring = false;
      if (secretPayloadPath) rmSync(secretPayloadPath, { force: true });
    }
  });

  // ---- Payload export (source laptop): copies files that Migrate steps read ----
  app.post('/api/payload/export', async (req) => {
    const m = requireManifest();
    const body = PayloadBody.parse(req.body);
    if (!isAbsolute(body.destinationPath)) throw httpError(400, 'destinationPath must be an absolute path.');
    const plan = ensurePlan(m);
    const result = await exportPayload(plan, m.items, body.destinationPath);
    logger.log(
      'info',
      `Payload export to ${body.destinationPath}: ${result.copied.length} copied, ${result.skipped.length} skipped`,
    );
    return { path: body.destinationPath, ...result };
  });

  app.post('/api/restore/pause', async () => {
    state.paused = true;
    logger.log('info', 'Pause requested');
    return { paused: true, restoring: state.restoring };
  });

  // ---- Verify ----
  app.post('/api/verify', async (req) => {
    const m = requireManifest();
    const body = VerifyBody.parse(req.body ?? {});
    logger.startRun('verify', now());
    const cr = collectorRun('verify');
    const results = await runCollectors(collectors, undefined, exec, cr).finally(cr.finish);
    const target = addSettingsItems(addCompanionItems(classifyPeripherals(results.flatMap((r) => r.items))));
    const checklist: ChecklistState = body.checklist;
    const report = verify(m, target, checklist, getRules());
    logger.log('info', `Verify finished: complete=${report.complete}`);
    return report;
  });

  // ---- Logs ----
  app.get<{ Querystring: { limit?: string } }>('/api/logs', async (req) => {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit ?? '500', 10) || 500, 1), 5000);
    return logger.read(limit);
  });

  // ---- Static UI ----
  app.setNotFoundHandler(async (req, reply) => {
    if (req.method === 'GET' && !req.url.startsWith('/api/') && existsSync(uiDir)) {
      const file = readStatic(uiDir, req.url);
      if (file) return reply.header('content-type', file.contentType).send(file.body);
    }
    return reply.code(404).send({ error: 'Not found' });
  });

  return app;
}

function httpError(statusCode: number, message: string, extra?: Record<string, unknown>): Error {
  return Object.assign(new Error(message), { statusCode, details: extra });
}

/** Starts the server on the loopback address only. Pass port 0 to pick a free port. */
export async function startServer(
  options: ServerOptions & { port?: number } = {},
): Promise<FastifyInstance> {
  const app = buildServer(options);
  await app.listen({ host: LISTEN_HOST, port: options.port ?? DEFAULT_PORT });
  return app;
}
