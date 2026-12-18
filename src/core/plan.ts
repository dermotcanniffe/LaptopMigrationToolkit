import { classify, effective, type RuleSet } from './classifier.js';
import { applyVersionPolicies, resolveVersionPolicy } from './flags.js';
import type { ChecklistEntry, Disposition, Manifest, MigrationItem, RestoreStep } from './types.js';

export type Plan = { steps: RestoreStep[]; checklist: ChecklistEntry[] };
export type PlanResult = Plan | { cycle: string[] };

/** Same content as catalog/rules.yaml. Used when the caller passes no rule set. */
export const DEFAULT_PLAN_RULES: RuleSet = {
  reinstallKinds: ['package', 'application', 'store-app', 'vscode-extension', 'npm-global', 'pip-global'],
  migrateKinds: [
    'settings', 'windows-setting', 'env-var', 'font', 'default-app', 'startup', 'scheduled-task',
    'mapped-drive', 'wifi', 'network', 'proxy', 'vpn', 'hosts', 'secret', 'repo', 'folder', 'file',
  ],
  skipKinds: ['cache', 'temp', 'driver'],
  manualKinds: ['peripheral'],
  cachePatterns: ['\\cache\\', '\\temp\\', '\\tmp\\', '/cache/', '/temp/', '/tmp/', '\\gpucache', 'code cache'],
};

const COPY_PREFIX = 'step:copy:';
const stepId = (itemId: string): string => `step:${itemId}`;
const q = (s: string): string => `'${s.replace(/'/g, "''")}'`;

function str(item: MigrationItem, key: string): string | undefined {
  const v = item.details[key];
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

function hasSource(item: MigrationItem, ...names: string[]): boolean {
  return item.source.some((s) => names.includes(s.toLowerCase()));
}

type Tool = 'node' | 'python' | 'vscode';

const PROVIDERS: Record<Tool, RegExp> = {
  node: /^(node(\.?js)?|openjs\.nodejs(\.lts)?|nodejs(-lts)?)$/i,
  python: /^(python(\s?3(\.\d+)*)?|python3|python\.python\.3.*)$/i,
  vscode: /^(visual studio code|vscode|code|microsoft\.visualstudiocode|microsoft visual studio code)$/i,
};

function isProvider(item: MigrationItem, tool: Tool): boolean {
  if (item.kind !== 'package' && item.kind !== 'application' && item.kind !== 'store-app') return false;
  const names = [item.name, str(item, 'packageId') ?? ''];
  return names.some((n) => PROVIDERS[tool].test(n.trim()));
}

function requiredTools(item: MigrationItem): Tool[] {
  const out = new Set<Tool>();
  const req = item.details['requires'];
  const list = Array.isArray(req) ? req : typeof req === 'string' ? [req] : [];
  for (const r of list) {
    if (r === 'node' || r === 'python' || r === 'vscode') out.add(r);
  }
  if (item.kind === 'vscode-extension') out.add('vscode');
  if (item.kind === 'npm-global') out.add('node');
  if (item.kind === 'pip-global') out.add('python');
  return [...out].sort();
}

function versionSuffix(item: MigrationItem, policy: string, sep: string): string {
  return policy === 'same' && item.installedVersion ? `${sep}${item.installedVersion}` : '';
}

/** Makes one payload path segment safe: no separators, reserved characters, or dot-only names. */
export function payloadSegment(text: string): string {
  const cleaned = [...text]
    .map((ch) => (ch.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(ch) ? '_' : ch))
    .join('')
    .replace(/[. ]+$/, '');
  return cleaned === '' ? '_' : cleaned;
}

function commandFor(item: MigrationItem, disposition: Disposition, policy: string): string {
  const id = str(item, 'packageId') ?? item.name;
  if (disposition === 'ReinstallFresh') {
    const same = policy === 'same' && item.installedVersion ? ` --version ${item.installedVersion}` : '';
    switch (item.kind) {
      case 'vscode-extension':
        return `code --install-extension ${id}${versionSuffix(item, policy, '@')}`;
      case 'npm-global':
        return `npm i -g ${id}${versionSuffix(item, policy, '@')}`;
      case 'pip-global':
        return `pip install ${id}${versionSuffix(item, policy, '==')}`;
      case 'store-app':
        return `winget install --id ${id} --source msstore --accept-package-agreements${same}`;
      default:
        if (hasSource(item, 'choco', 'chocolatey')) return `choco install ${id} -y${same}`;
        if (hasSource(item, 'winget')) return `winget install --id ${id} --exact${same}`;
        if (hasSource(item, 'npm')) return `npm i -g ${id}${versionSuffix(item, policy, '@')}`;
        if (hasSource(item, 'pip')) return `pip install ${id}${versionSuffix(item, policy, '==')}`;
        return `winget install --name ${q(item.name)}${same}`;
    }
  }
  const payload = `<bundle>\\${payloadSegment(item.kind)}\\${payloadSegment(item.name)}`;
  const path = str(item, 'path');
  switch (item.kind) {
    case 'wifi':
      return `netsh wlan add profile filename=${q(str(item, 'profilePath') ?? `${payload}.xml`)} user=all`;
    case 'env-var':
      return `[Environment]::SetEnvironmentVariable(${q(item.name)}, ${q(str(item, 'value') ?? '')}, 'User')`;
    case 'hosts':
      return `Add-Content -Path 'C:\\Windows\\System32\\drivers\\etc\\hosts' -Value (Get-Content ${q(`${payload}.txt`)})`;
    case 'secret':
      return `Restore-Secret -Name ${q(item.secretRef?.name ?? item.name)} -Type ${q(item.secretRef?.type ?? 'unknown')} -Destination ${q(item.secretRef?.sourcePath ?? path ?? '')} # from Secret Bundle`;
    case 'repo':
      return str(item, 'remote')
        ? `git clone ${q(str(item, 'remote') as string)} ${q(path ?? item.name)}`
        : `Copy-Item -LiteralPath ${q(payload)} -Destination ${q(path ?? item.name)} -Recurse -Force`;
    case 'font':
      return `Copy-Item -LiteralPath ${q(payload)} -Destination "$env:LOCALAPPDATA\\Microsoft\\Windows\\Fonts"`;
    default: {
      const reg = str(item, 'registryKey');
      if (reg) return `reg import ${q(`${payload}.reg`)} # ${reg}`;
      if (path) return `Copy-Item -LiteralPath ${q(payload)} -Destination ${q(path)} -Recurse -Force`;
      return `Restore-ToolkitItem -Id ${q(item.id)} -Kind ${q(item.kind)} -Name ${q(item.name)}`;
    }
  }
}

function needsAdmin(item: MigrationItem, disposition: Disposition): boolean {
  if (item.details['requiresAdmin'] === true) return true;
  if (item.kind === 'hosts' || item.kind === 'wifi' || item.kind === 'scheduled-task') return true;
  if (disposition === 'ReinstallFresh' && hasSource(item, 'choco', 'chocolatey')) return true;
  return /^HKLM/i.test(str(item, 'registryKey') ?? '');
}

function checklistFor(item: MigrationItem, rationale: string): ChecklistEntry {
  const text =
    str(item, 'instructions') ?? str(item, 'recreate') ?? str(item, 'note') ?? str(item, 'reason');
  const base = text ?? `Restore "${item.name}" (${item.kind}) by hand on the Target Device.`;
  return { itemId: item.id, instructions: text ? base : `${base} ${rationale}`.trim() };
}

/** Finds items that sit on a dependency cycle among the nodes still unordered. */
function cycleMembers(remaining: Set<string>, edges: Map<string, string[]>): string[] {
  // Tarjan's strongly connected components, restricted to the remaining nodes.
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const members = new Set<string>();
  const visit = (v: string): void => {
    idx.set(v, index);
    low.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);
    for (const w of edges.get(v) ?? []) {
      if (!remaining.has(w)) continue;
      if (!idx.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v) as number, low.get(w) as number));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v) as number, idx.get(w) as number));
      }
    }
    if (low.get(v) === idx.get(v)) {
      const comp: string[] = [];
      let w: string;
      do {
        w = stack.pop() as string;
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      if (comp.length > 1 || (edges.get(v) ?? []).includes(v)) comp.forEach((c) => members.add(c));
    }
  };
  for (const v of [...remaining].sort()) if (!idx.has(v)) visit(v);
  return [...members].sort();
}

/**
 * Builds the Restore Plan. Pure and deterministic. Returns the cycle members (item ids)
 * and no plan when step dependencies contain a cycle.
 */
export function buildPlan(m: Manifest, rules: RuleSet = DEFAULT_PLAN_RULES): PlanResult {
  const proposals = classify(m.items, rules);
  const steps: RestoreStep[] = [];
  const checklist: ChecklistEntry[] = [];
  const reinstallIds = new Set<string>();
  const stepItem = new Map<string, MigrationItem>(); // item id -> item, for items with steps

  m.items.forEach((item, i) => {
    const proposal = proposals[i];
    if (!proposal) return;
    const disposition = effective(item, proposal, m.overrides);
    if (disposition === 'Manual') {
      checklist.push(checklistFor(item, proposal.rationale));
    } else if (disposition === 'Migrate' || disposition === 'ReinstallFresh') {
      const policy = resolveVersionPolicy(item.id, m.overrides);
      steps.push({
        id: stepId(item.id),
        itemId: item.id,
        dependsOn: [],
        automated: true,
        requiresAdmin: needsAdmin(item, disposition),
        command: commandFor(item, disposition, policy),
      });
      stepItem.set(item.id, item);
      if (disposition === 'ReinstallFresh') reinstallIds.add(item.id);
    }
  });

  // Dependencies: explicit dependsOn plus tool hints.
  const providers: Record<Tool, string[]> = { node: [], python: [], vscode: [] };
  for (const item of stepItem.values()) {
    for (const t of Object.keys(providers) as Tool[]) if (isProvider(item, t)) providers[t].push(item.id);
  }
  for (const t of Object.keys(providers) as Tool[]) providers[t].sort();
  for (const step of steps) {
    const item = stepItem.get(step.itemId) as MigrationItem;
    const deps = new Set<string>();
    for (const d of item.dependsOn ?? []) if (stepItem.has(d)) deps.add(stepId(d));
    for (const t of requiredTools(item)) {
      const p = providers[t].find((id) => id !== item.id);
      if (p) deps.add(stepId(p));
    }
    step.dependsOn = [...deps].sort();
  }

  // Copy steps for uncovered folders the user chose to migrate.
  for (const path of Object.keys(m.coverageDecisions).sort()) {
    if (m.coverageDecisions[path] !== 'Migrate') continue;
    steps.push({
      id: `${COPY_PREFIX}${path}`,
      itemId: `folder:${path}`,
      dependsOn: [],
      automated: true,
      requiresAdmin: false,
      command: `Copy-Item -LiteralPath ${q(path)} -Destination ${q('<destination chosen by user>')} -Recurse`,
    });
  }

  // Deterministic topological order (Kahn, smallest ready id first).
  const byId = new Map(steps.map((s) => [s.id, s]));
  const indeg = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  const edges = new Map<string, string[]>(); // step id -> its dependencies
  for (const s of steps) {
    edges.set(s.id, s.dependsOn);
    indeg.set(s.id, s.dependsOn.length);
    for (const d of s.dependsOn) dependents.set(d, [...(dependents.get(d) ?? []), s.id]);
  }
  const ready = steps.filter((s) => s.dependsOn.length === 0).map((s) => s.id).sort();
  const ordered: RestoreStep[] = [];
  while (ready.length > 0) {
    const id = ready.shift() as string;
    ordered.push(byId.get(id) as RestoreStep);
    for (const dep of dependents.get(id) ?? []) {
      const n = (indeg.get(dep) as number) - 1;
      indeg.set(dep, n);
      if (n === 0) {
        ready.push(dep);
        ready.sort();
      }
    }
  }
  if (ordered.length < steps.length) {
    const remaining = new Set(steps.filter((s) => !ordered.includes(s)).map((s) => s.id));
    const itemIds = cycleMembers(remaining, edges).map((id) => (byId.get(id) as RestoreStep).itemId);
    return { cycle: itemIds };
  }

  const reinstall = applyVersionPolicies(
    ordered.filter((s) => reinstallIds.has(s.itemId)),
    m.overrides,
  );
  const policyByStep = new Map(reinstall.map((s) => [s.id, s.versionPolicy]));
  const final = ordered.map((s) => {
    const p = policyByStep.get(s.id);
    return p ? { ...s, versionPolicy: p } : s;
  });
  return { steps: final, checklist };
}
