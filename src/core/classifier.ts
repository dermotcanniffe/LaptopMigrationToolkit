import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import type { Disposition, MigrationItem, Override, OverrideMap, Proposal } from './types.js';

export const RuleSetSchema = z.object({
  reinstallKinds: z.array(z.string()),
  migrateKinds: z.array(z.string()),
  skipKinds: z.array(z.string()),
  manualKinds: z.array(z.string()),
  cachePatterns: z.array(z.string()),
});
export type RuleSet = z.infer<typeof RuleSetSchema>;

/** Parses and validates rules YAML text. Throws a ZodError on invalid content. */
export function parseRules(yamlText: string): RuleSet {
  return RuleSetSchema.parse(parseYaml(yamlText));
}

/** Loads and validates a rules file such as catalog/rules.yaml. */
export function loadRules(path: string): RuleSet {
  return parseRules(readFileSync(path, 'utf8'));
}

function textDetail(item: MigrationItem, key: string): string | undefined {
  const v = item.details[key];
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

function isCacheOrTemp(item: MigrationItem, rules: RuleSet): boolean {
  if (item.details['cache'] === true || item.details['temporary'] === true) return true;
  const hay = [item.name, textDetail(item, 'path') ?? '']
    .join('\n')
    .toLowerCase();
  return rules.cachePatterns.some((p) => p !== '' && hay.includes(p.toLowerCase()));
}

function decide(item: MigrationItem, rules: RuleSet): { disposition: Disposition; rationale: string } {
  if (item.secretRef && item.details['osProtected'] === true) {
    return {
      disposition: 'Manual',
      rationale: `The operating system protects this secret, so it cannot be exported. ${
        textDetail(item, 'recreate') ?? 'Re-create it manually on the Target Device.'
      }`,
    };
  }
  if (item.settingsSafe === false) {
    const reason = textDetail(item, 'reason') ?? textDetail(item, 'note');
    return {
      disposition: 'Manual',
      rationale: `Unsafe to copy automatically${reason ? `: ${reason}` : ''}. Restore by hand.`,
    };
  }
  if (item.peripheralClass === 'internal') {
    return { disposition: 'Skip', rationale: 'Internal device of the Source Device. Its driver is not migrated.' };
  }
  if (rules.skipKinds.includes(item.kind)) {
    return { disposition: 'Skip', rationale: `Items of kind "${item.kind}" are not worth migrating.` };
  }
  if (isCacheOrTemp(item, rules)) {
    return { disposition: 'Skip', rationale: 'Cache or temporary data can be regenerated.' };
  }
  if (rules.manualKinds.includes(item.kind)) {
    return { disposition: 'Manual', rationale: `Items of kind "${item.kind}" have no automated restore action.` };
  }
  if (rules.reinstallKinds.includes(item.kind)) {
    return { disposition: 'ReinstallFresh', rationale: 'Installable from a package source, so install it fresh.' };
  }
  if (rules.migrateKinds.includes(item.kind)) {
    return { disposition: 'Migrate', rationale: 'User-created settings or files that cannot be reinstalled.' };
  }
  return { disposition: 'Manual', rationale: `No restore action is known for kind "${item.kind}".` };
}

/** Pure and deterministic: one Proposal per item, in input order. */
export function classify(items: MigrationItem[], rules: RuleSet): Proposal[] {
  return items.map((item) => ({ itemId: item.id, ...decide(item, rules) }));
}

/** The Disposition in force: the Override if one exists, otherwise the proposal. */
export function effective(item: MigrationItem, proposal: Proposal, overrides: OverrideMap): Disposition {
  return overrides[item.id]?.disposition ?? proposal.disposition;
}

/** Returns a new map with the Override set. */
export function setOverride(overrides: OverrideMap, itemId: string, override: Override): OverrideMap {
  return { ...overrides, [itemId]: override };
}

/** Returns a new map without the Override for itemId. */
export function resetOverride(overrides: OverrideMap, itemId: string): OverrideMap {
  const rest = { ...overrides };
  delete rest[itemId];
  return rest;
}
