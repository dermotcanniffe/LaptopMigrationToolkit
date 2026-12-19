import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import type { Plan } from '../core/plan.js';
import type { MigrationItem } from '../core/types.js';
import { expandEnv } from '../runner/env.js';

const execFileAsync = promisify(execFile);

export interface PayloadResult {
  copied: { itemId: string; name: string; target: string }[];
  skipped: { itemId: string; name: string; reason: string }[];
}

export interface PayloadDeps {
  /** Exports a registry key to a .reg file. Defaults to reg.exe. */
  regExport?: (key: string, file: string) => Promise<void>;
  /** Path of the hosts file. Defaults to the Windows location. */
  hostsPath?: string;
}

const BUNDLE_REF = /'<bundle>\\((?:[^']|'')+)'/;

async function defaultRegExport(key: string, file: string): Promise<void> {
  await execFileAsync('reg.exe', ['export', key, file, '/y'], { windowsHide: true });
}

/** Relative payload path a Plan step reads, for example `font\Fira.ttf`. */
export function payloadRelPath(command: string): string | undefined {
  const m = BUNDLE_REF.exec(command);
  return m?.[1]?.replace(/''/g, "'");
}

/**
 * Copies the files that Migrate steps in the Plan read from the payload folder into `destination`.
 * Sources are only read. Secrets and Wi-Fi profiles are not exported here.
 */
export async function exportPayload(
  plan: Plan,
  items: MigrationItem[],
  destination: string,
  deps: PayloadDeps = {},
): Promise<PayloadResult> {
  const root = resolve(destination);
  const byId = new Map(items.map((i) => [i.id, i]));
  const result: PayloadResult = { copied: [], skipped: [] };
  const regExport = deps.regExport ?? defaultRegExport;
  const hostsPath = deps.hostsPath ?? join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'drivers', 'etc', 'hosts');

  for (const step of plan.steps) {
    const rel = payloadRelPath(step.command);
    if (!rel) continue;
    const item = byId.get(step.itemId);
    if (!item) continue;
    const skip = (reason: string): void => {
      result.skipped.push({ itemId: item.id, name: item.name, reason });
    };
    const target = resolve(root, rel);
    if (target !== root && !target.startsWith(root + sep)) {
      skip('Payload path escapes the destination folder.');
      continue;
    }
    try {
      mkdirSync(dirname(target), { recursive: true });
      const regKey = item.details['registryKey'];
      const path = item.details['path'];
      if (rel.toLowerCase().endsWith('.reg') && typeof regKey === 'string' && regKey !== '') {
        await regExport(regKey, target);
      } else if (item.kind === 'hosts') {
        if (!existsSync(hostsPath)) {
          skip('Hosts file not found.');
          continue;
        }
        cpSync(hostsPath, target);
      } else if (item.kind === 'wifi') {
        skip('Wi-Fi profiles are not exported yet. Re-add the network by hand.');
        continue;
      } else if (typeof path === 'string' && path !== '') {
        const source = expandEnv(path);
        if (!existsSync(source)) {
          skip(`Source not found: ${source}`);
          continue;
        }
        cpSync(source, target, { recursive: true, force: true });
      } else {
        skip('No source path or registry key is recorded for this item.');
        continue;
      }
      result.copied.push({ itemId: item.id, name: item.name, target });
    } catch (e) {
      skip(e instanceof Error ? e.message : String(e));
    }
  }
  return result;
}
