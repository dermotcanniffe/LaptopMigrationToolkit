import { describe, expect, it } from 'vitest';
import { countsByCategory, countsByDisposition, filterItems } from './itemView.js';
import type { Disposition, ImprovementFlag, MigrationItem } from './types.js';

const mk = (id: string, category: MigrationItem['category'], name: string, source: string[]): MigrationItem => ({
  id,
  kind: 'pkg',
  category,
  name,
  source,
  details: {},
});
const items = [
  mk('a', 'Packages', 'Git', ['winget']),
  mk('b', 'Applications', 'Slack', ['msstore']),
  mk('c', 'Packages', 'Node', ['choco']),
];
const disp: Record<string, Disposition> = { a: 'Migrate', b: 'Skip' };
const flags: ImprovementFlag[] = [{ itemId: 'c', kind: 'unused' }];

describe('itemView', () => {
  it('counts sum to the item count', () => {
    expect(countsByDisposition(items, disp)).toEqual({ Migrate: 1, ReinstallFresh: 0, Skip: 1, Manual: 1 });
    expect(countsByCategory(items).Packages).toBe(2);
  });

  it('ANDs criteria and searches case-insensitively', () => {
    expect(filterItems(items, disp, flags, { category: 'Packages', text: 'GIT' }).map((i) => i.id)).toEqual(['a']);
    expect(filterItems(items, disp, flags, { flag: 'unused' }).map((i) => i.id)).toEqual(['c']);
    expect(filterItems(items, disp, flags, { disposition: 'Skip', category: 'Packages' })).toEqual([]);
    expect(filterItems(items, disp, flags, { text: 'MSSTORE' }).map((i) => i.id)).toEqual(['b']);
    expect(filterItems(items, disp, flags, {})).toHaveLength(3);
  });
});
