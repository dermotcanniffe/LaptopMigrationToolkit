import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { z } from 'zod';
import type { MigrationItem } from './types.js';

/** A settings location: a file/folder path or a registry key. Exactly one of the two is set. */
export const CatalogLocationSchema = z
  .object({
    path: z.string().min(1).optional(),
    registryKey: z.string().min(1).optional(),
    safeToCopy: z.boolean(),
    note: z.string().optional(),
  })
  .refine((l) => (l.path === undefined) !== (l.registryKey === undefined), {
    message: 'Provide exactly one of path or registryKey',
  });
export type CatalogLocation = z.infer<typeof CatalogLocationSchema>;

export const CatalogEntrySchema = z.object({
  app: z.string().min(1),
  /** Case-insensitive regular expression tested against the installed application name. */
  match: z.string().min(1),
  locations: z.array(CatalogLocationSchema),
});
export type CatalogEntry = z.infer<typeof CatalogEntrySchema>;

export const SettingsCatalogSchema = z.object({ entries: z.array(CatalogEntrySchema) });
export type SettingsCatalog = z.infer<typeof SettingsCatalogSchema>;

export interface InstalledApp {
  name: string;
  /** ISO date or date-time. */
  installDate?: string;
}

export interface DirInfo {
  path: string;
  /** ISO date or date-time of last modification. */
  modified: string;
}

/** An unverified candidate settings location found by Settings Discovery. */
export interface Candidate {
  path: string;
  modified: string;
  verified: false;
}

/** Parses and validates catalog YAML text. Throws a ZodError on invalid content. */
export function parseSettingsCatalog(yamlText: string): SettingsCatalog {
  return SettingsCatalogSchema.parse(parseYaml(yamlText) ?? { entries: [] });
}

/**
 * Loads the shipped catalog, then every *.yaml / *.yml file in the user extension
 * folder (sorted by name). User entries come after shipped entries.
 */
export function loadSettingsCatalog(shippedPath: string, userDir?: string): SettingsCatalog {
  const entries = [...parseSettingsCatalog(readFileSync(shippedPath, 'utf8')).entries];
  if (userDir !== undefined && existsSync(userDir)) {
    const files = readdirSync(userDir)
      .filter((f) => /\.ya?ml$/i.test(f))
      .sort();
    for (const f of files) {
      entries.push(...parseSettingsCatalog(readFileSync(join(userDir, f), 'utf8')).entries);
    }
  }
  return { entries };
}

function matches(entry: CatalogEntry, app: InstalledApp): boolean {
  try {
    return new RegExp(entry.match, 'i').test(app.name);
  } catch {
    return false;
  }
}

function itemId(key: string): string {
  return createHash('sha256').update(`settings|catalog|${key}`.toLowerCase()).digest('hex').slice(0, 16);
}

/** True when any catalog entry matches the application. */
export function isCatalogued(app: InstalledApp, catalog: SettingsCatalog): boolean {
  return catalog.entries.some((e) => matches(e, app));
}

/**
 * One ApplicationSettings item per catalogued location of an installed app, only
 * where `exists` reports the location (path or registry key) is present.
 */
export function catalogItems(
  apps: InstalledApp[],
  catalog: SettingsCatalog,
  exists: (location: string) => boolean,
): MigrationItem[] {
  const items = new Map<string, MigrationItem>();
  for (const app of apps) {
    for (const entry of catalog.entries) {
      if (!matches(entry, app)) continue;
      for (const loc of entry.locations) {
        const where = loc.path ?? loc.registryKey;
        if (where === undefined || !exists(where)) continue;
        const id = itemId(`${entry.app}|${where}`);
        if (items.has(id)) continue;
        items.set(id, {
          id,
          kind: 'settings',
          category: 'ApplicationSettings',
          name: `${entry.app} settings: ${where}`,
          source: ['settings-catalog'],
          settingsSafe: loc.safeToCopy,
          details: {
            app: entry.app,
            ...(loc.path !== undefined ? { path: loc.path } : { registryKey: loc.registryKey }),
            ...(loc.note !== undefined ? { note: loc.note } : {}),
          },
        });
      }
    }
  }
  return [...items.values()];
}

/** Directories modified after the application's install date. No install date means no candidates. */
export function discoverCandidates(app: InstalledApp, dirs: DirInfo[]): Candidate[] {
  if (app.installDate === undefined) return [];
  const installed = Date.parse(app.installDate);
  if (Number.isNaN(installed)) return [];
  return dirs
    .filter((d) => Date.parse(d.modified) > installed)
    .map((d) => ({ path: d.path, modified: d.modified, verified: false as const }));
}

export const USER_CATALOG_FILE = 'settings.user.yaml';

/**
 * Records a user-confirmed candidate in the user extension file inside `userDir`.
 * The app's regex is its escaped name. Existing entries are kept; duplicates are not added.
 */
export function saveConfirmedCandidate(
  userDir: string,
  app: InstalledApp,
  candidate: Pick<Candidate, 'path'>,
  opts: { safeToCopy?: boolean; note?: string } = {},
): SettingsCatalog {
  mkdirSync(userDir, { recursive: true });
  const file = join(userDir, USER_CATALOG_FILE);
  const catalog = existsSync(file) ? parseSettingsCatalog(readFileSync(file, 'utf8')) : { entries: [] };
  let entry = catalog.entries.find((e) => e.app === app.name);
  if (!entry) {
    entry = { app: app.name, match: `^${app.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, locations: [] };
    catalog.entries.push(entry);
  }
  if (!entry.locations.some((l) => l.path === candidate.path)) {
    entry.locations.push({
      path: candidate.path,
      safeToCopy: opts.safeToCopy ?? false,
      ...(opts.note !== undefined ? { note: opts.note } : {}),
    });
  }
  writeFileSync(file, stringifyYaml(catalog), 'utf8');
  return catalog;
}
