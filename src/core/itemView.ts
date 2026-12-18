import {
  CATEGORIES,
  DISPOSITIONS,
  type Category,
  type Disposition,
  type ImprovementFlag,
  type MigrationItem,
} from './types.js';

/** Effective Disposition per item id (proposal with user overrides applied). */
export type DispositionMap = Record<string, Disposition>;

/** Disposition used for an item with no entry in the map, so counts always sum to the item count. */
export const FALLBACK_DISPOSITION: Disposition = 'Manual';

export interface ItemFilter {
  category?: Category;
  disposition?: Disposition;
  flag?: ImprovementFlag['kind'];
  /** Case-insensitive substring match over name, kind, and source. Blank matches everything. */
  text?: string;
}

function dispositionOf(item: MigrationItem, dispositions: DispositionMap): Disposition {
  return dispositions[item.id] ?? FALLBACK_DISPOSITION;
}

export function countsByDisposition(
  items: MigrationItem[],
  dispositions: DispositionMap,
): Record<Disposition, number> {
  const counts = Object.fromEntries(DISPOSITIONS.map((d) => [d, 0])) as Record<Disposition, number>;
  for (const item of items) counts[dispositionOf(item, dispositions)]++;
  return counts;
}

export function countsByCategory(items: MigrationItem[]): Record<Category, number> {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  for (const item of items) counts[item.category]++;
  return counts;
}

/** Items satisfying every given criterion (AND). */
export function filterItems(
  items: MigrationItem[],
  dispositions: DispositionMap,
  flags: ImprovementFlag[],
  filter: ItemFilter,
): MigrationItem[] {
  const needle = filter.text?.trim().toLowerCase() ?? '';
  const flagged = filter.flag
    ? new Set(flags.filter((f) => f.kind === filter.flag).map((f) => f.itemId))
    : undefined;
  return items.filter((item) => {
    if (filter.category && item.category !== filter.category) return false;
    if (filter.disposition && dispositionOf(item, dispositions) !== filter.disposition) return false;
    if (flagged && !flagged.has(item.id)) return false;
    if (needle) {
      const hay = [item.name, item.kind, ...item.source].join('\n').toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}
