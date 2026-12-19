import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { DispositionSchema } from './types.js';
import type { MigrationItem, Peripheral, PeripheralClass } from './types.js';

export const InternalIdRuleSchema = z.object({
  description: z.string().optional(),
  vendorId: z.string().optional(),
  productId: z.string().optional(),
  namePattern: z.string().optional(),
});
export type InternalIdRule = z.infer<typeof InternalIdRuleSchema>;

const SoftwareSchema = z.object({
  name: z.string(),
  packageId: z.string().optional(),
  url: z.string().optional(),
});
const SettingsLocationSchema = z.object({
  path: z.string().optional(),
  registryKey: z.string().optional(),
  safeToCopy: z.boolean().default(false),
  note: z.string().optional(),
});
export const PersonalDeviceEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  vendorId: z.string(),
  productIds: z.array(z.string()).optional(),
  namePattern: z.string().optional(),
  software: z.array(SoftwareSchema).default([]),
  settings: z.array(SettingsLocationSchema).default([]),
});
export type PersonalDeviceEntry = z.infer<typeof PersonalDeviceEntrySchema>;

export const PeripheralCatalogSchema = z.object({
  internalDevices: z.array(InternalIdRuleSchema).default([]),
  personalDevices: z.array(PersonalDeviceEntrySchema).default([]),
});
export type PeripheralCatalog = z.infer<typeof PeripheralCatalogSchema>;

/** User-supplied data for a Personal Peripheral without a catalog entry. */
export const PeripheralAnnotationSchema = z.object({
  note: z.string().optional(),
  url: z.string().optional(),
  disposition: DispositionSchema.optional(),
});
export type PeripheralAnnotation = z.infer<typeof PeripheralAnnotationSchema>;
/** Annotations keyed by Peripheral id. Stored in the manifest as plain data. */
export type PeripheralAnnotations = Record<string, PeripheralAnnotation>;

export function parsePeripheralCatalog(yamlText: string): PeripheralCatalog {
  return PeripheralCatalogSchema.parse(parseYaml(yamlText));
}

export function loadPeripheralCatalog(path: string): PeripheralCatalog {
  return parsePeripheralCatalog(readFileSync(path, 'utf8'));
}

const same = (a: string | undefined, b: string | undefined): boolean =>
  a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase();

function ruleMatches(p: Peripheral, r: InternalIdRule): boolean {
  if (r.vendorId === undefined && r.productId === undefined && !r.namePattern) return false;
  if (r.vendorId !== undefined && !same(r.vendorId, p.vendorId)) return false;
  if (r.productId !== undefined && !same(r.productId, p.productId)) return false;
  if (r.namePattern && !p.name.toLowerCase().includes(r.namePattern.toLowerCase())) return false;
  return true;
}

/** Returns 'internal' when any rule matches the Peripheral's identifiers, otherwise 'personal'. */
export function classifyPeripheral(p: Peripheral, internalIds: InternalIdRule[]): PeripheralClass {
  return internalIds.some((r) => ruleMatches(p, r)) ? 'internal' : 'personal';
}

function entryMatches(p: Peripheral, e: PersonalDeviceEntry): boolean {
  if (!same(e.vendorId, p.vendorId)) return false;
  if (e.productIds && e.productIds.length > 0 && !e.productIds.some((id) => same(id, p.productId))) return false;
  if (e.namePattern && !p.name.toLowerCase().includes(e.namePattern.toLowerCase())) return false;
  return true;
}

/**
 * Companion software and settings items for a Personal Peripheral with a catalog entry.
 * Returns an empty list for Internal Devices and for unknown Personal Peripherals.
 * Ids depend on the catalog entry, not the device instance, so they match across laptops and several devices
 * from one vendor yield the same items.
 */
export function peripheralItems(p: Peripheral, catalog: PeripheralCatalog): MigrationItem[] {
  if (classifyPeripheral(p, catalog.internalDevices) === 'internal') return [];
  const items: MigrationItem[] = [];
  for (const e of catalog.personalDevices.filter((x) => entryMatches(p, x))) {
    const softwareIds: string[] = [];
    for (const s of e.software) {
      const id = `peripheral:${e.id}:software:${s.name}`;
      softwareIds.push(id);
      items.push({
        id,
        kind: 'package',
        category: 'Peripherals',
        name: s.name,
        source: ['peripheral-catalog'],
        peripheralClass: 'personal',
        details: {
          ...(s.packageId ? { packageId: s.packageId, manager: 'chocolatey' } : {}),
          ...(s.url ? { url: s.url } : {}),
          peripheralId: p.id,
          peripheralName: p.name,
        },
      });
    }
    for (const loc of e.settings) {
      const where = loc.path ?? loc.registryKey ?? '';
      items.push({
        id: `peripheral:${e.id}:settings:${where}`,
        kind: 'settings',
        category: 'ApplicationSettings',
        name: `${e.name} settings`,
        source: ['peripheral-catalog'],
        settingsSafe: loc.safeToCopy,
        peripheralClass: 'personal',
        ...(softwareIds.length > 0 ? { dependsOn: softwareIds } : {}),
        details: {
          ...(loc.path ? { path: loc.path } : {}),
          ...(loc.registryKey ? { registryKey: loc.registryKey } : {}),
          ...(loc.note ? { note: loc.note } : {}),
          peripheralId: p.id,
          peripheralName: p.name,
        },
      });
    }
  }
  return items;
}

/** Attaches a user annotation to an item as plain data under details.annotation. */
export function annotatePeripheralItem(item: MigrationItem, annotation: PeripheralAnnotation): MigrationItem {
  return { ...item, details: { ...item.details, annotation: PeripheralAnnotationSchema.parse(annotation) } };
}
