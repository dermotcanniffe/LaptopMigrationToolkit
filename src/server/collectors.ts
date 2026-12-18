import { join } from 'node:path';
import type { CollectorDef } from '../runner/collectorRunner.js';
import type { Category } from '../core/types.js';

const COLLECTORS: ReadonlyArray<[id: string, category: Category]> = [
  ['winget', 'Packages'],
  ['chocolatey', 'Packages'],
  ['registry-programs', 'Applications'],
  ['store-apps', 'Applications'],
  ['npm-global', 'DeveloperEnvironment'],
  ['pip-global', 'DeveloperEnvironment'],
  ['vscode-extensions', 'DeveloperEnvironment'],
  ['environment-variables', 'DeveloperEnvironment'],
  ['git-repos', 'DataLocations'],
  ['windows-settings', 'WindowsSettings'],
  ['default-apps', 'WindowsSettings'],
  ['fonts', 'WindowsSettings'],
  ['startup-items', 'WindowsSettings'],
  ['scheduled-tasks', 'WindowsSettings'],
  ['hosts-file', 'Network'],
  ['mapped-drives', 'Network'],
  ['network-adapters', 'Network'],
  ['proxy', 'Network'],
  ['vpn-profiles', 'Network'],
  ['wifi-profiles', 'Network'],
  ['peripherals', 'Peripherals'],
  ['secrets', 'Secrets'],
];

/** The shipped Collectors, with script paths under `<root>/powershell/collectors`. */
export function defaultCollectors(root: string): CollectorDef[] {
  return COLLECTORS.map(([id, category]) => ({
    id,
    category,
    script: join(root, 'powershell', 'collectors', `${id}.ps1`),
    requiresAdmin: false,
  }));
}
