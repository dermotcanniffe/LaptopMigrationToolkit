import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { DirInfo, InstalledApp } from '../core/settingsCatalog.js';
import type { MigrationItem } from '../core/types.js';
import { expandEnv } from '../runner/env.js';

type Env = Record<string, string | undefined>;

const ROOT_VARS = ['APPDATA', 'LOCALAPPDATA'] as const;

/** The per-user application data folders that Settings Discovery looks in. */
export function appDataRoots(env: Env = process.env): string[] {
  return ROOT_VARS.flatMap((v) => (env[v] ? [env[v] as string] : []));
}

/** Turns an absolute path under %LOCALAPPDATA% or %APPDATA% back into its %VAR% form so it works on another PC. */
export function collapseEnv(path: string, env: Env = process.env): string {
  const abs = resolve(path);
  // LOCALAPPDATA first: on some systems it sits below APPDATA's parent but never inside APPDATA.
  for (const v of ['LOCALAPPDATA', 'APPDATA'] as const) {
    const root = env[v];
    if (!root) continue;
    const r = resolve(root);
    if (abs.toLowerCase() === r.toLowerCase()) return `%${v}%`;
    if (abs.toLowerCase().startsWith(r.toLowerCase() + sep)) return `%${v}%${abs.slice(r.length)}`;
  }
  return abs;
}

/** True when the path is an existing folder directly or deeply inside an application data folder. */
export function isUnderAppData(path: string, env: Env = process.env): boolean {
  const abs = resolve(expandEnv(path, env)).toLowerCase();
  return appDataRoots(env).some((r) => abs.startsWith(resolve(r).toLowerCase() + sep));
}

function registryKeyExists(key: string): boolean {
  if (process.platform !== 'win32') return false;
  try {
    execFileSync('reg.exe', ['query', key], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

/** Whether a catalogued location exists on this device. Registry locations start with HK. */
export function locationExists(location: string, env: Env = process.env): boolean {
  if (/^HK[A-Z_]+[\\:]/i.test(location)) return registryKeyExists(location.replace(/^([A-Za-z_]+):/, '$1'));
  return existsSync(expandEnv(location, env));
}

/** Top-level folders of %APPDATA% and %LOCALAPPDATA% with their last-modified time. */
export function listAppDataDirs(env: Env = process.env): DirInfo[] {
  const out: DirInfo[] = [];
  for (const root of appDataRoots(env)) {
    let names: string[] = [];
    try {
      names = readdirSync(root);
    } catch {
      continue;
    }
    for (const name of names) {
      const path = join(root, name);
      try {
        const st = statSync(path);
        if (st.isDirectory()) out.push({ path, modified: st.mtime.toISOString() });
      } catch {
        // Unreadable entries are skipped.
      }
    }
  }
  return out;
}

/** Installed applications taken from package items. Only the registry Collector records an install date. */
export function installedApps(items: MigrationItem[]): { app: InstalledApp; itemId: string }[] {
  return items
    .filter((i) => i.kind === 'package')
    .map((i) => {
      const date = i.details['installDate'];
      return {
        itemId: i.id,
        app: { name: i.name, ...(typeof date === 'string' && date !== '' ? { installDate: date } : {}) },
      };
    });
}
