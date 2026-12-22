import { join } from 'node:path';
import type { CollectorDef } from '../runner/collectorRunner.js';
import type { Category } from '../core/types.js';

/**
 * Each Collector with the Category its script emits (checked against the scripts by test/collectors.test.ts)
 * and whether it needs administrator rights for complete results.
 *
 * Only scheduled-tasks is marked: Windows returns just the tasks the caller may read, and tasks created
 * by installers often restrict that to administrators. Every other Collector reads per-user data or
 * data that standard users can read (HKLM Uninstall and Run keys, the hosts file, winget, choco, npm).
 * This was reasoned from the scripts and a non-elevated run on one machine; no elevated comparison
 * has been done.
 */
/** git-repos walks every local drive and runs several git commands per repository. 109 repositories took 40 seconds warm on one machine. */
const LONG_SCAN_TIMEOUT_MS = 5 * 60_000;

const COLLECTORS: ReadonlyArray<[id: string, category: Category, requiresAdmin?: boolean, timeoutMs?: number]> = [
  ['winget', 'Packages'],
  ['chocolatey', 'Packages'],
  ['registry-programs', 'Applications'],
  ['store-apps', 'Applications'],
  ['npm-global', 'Packages'],
  ['pip-global', 'Packages'],
  ['vscode-extensions', 'DeveloperEnvironment'],
  ['environment-variables', 'WindowsSettings'],
  ['git-repos', 'DataLocations', false, LONG_SCAN_TIMEOUT_MS],
  ['windows-settings', 'WindowsSettings'],
  ['default-apps', 'WindowsSettings'],
  ['fonts', 'WindowsSettings'],
  ['startup-items', 'WindowsSettings'],
  ['scheduled-tasks', 'WindowsSettings', true],
  ['hosts-file', 'Network'],
  ['mapped-drives', 'WindowsSettings'],
  ['network-adapters', 'Network'],
  ['proxy', 'Network'],
  ['vpn-profiles', 'Network'],
  ['wifi-profiles', 'Network'],
  ['peripherals', 'Peripherals'],
  ['secrets', 'Secrets'],
];

/** The shipped Collectors, with script paths under `<root>/powershell/collectors`. */
export function defaultCollectors(root: string): CollectorDef[] {
  return COLLECTORS.map(([id, category, requiresAdmin = false, timeoutMs]) => ({
    id,
    category,
    script: join(root, 'powershell', 'collectors', `${id}.ps1`),
    requiresAdmin,
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
  }));
}
