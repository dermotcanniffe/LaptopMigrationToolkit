import { describe, expect, it } from 'vitest';
import { classify, effective, loadRules, resetOverride, setOverride } from '../src/core/classifier.js';
import type { MigrationItem } from '../src/core/types.js';

const rules = loadRules('catalog/rules.yaml');

function item(over: Partial<MigrationItem>): MigrationItem {
  return { id: 'i1', kind: 'package', category: 'Packages', name: 'x', source: [], details: {}, ...over };
}

describe('classify', () => {
  it('maps item types to dispositions with rationale', () => {
    const items = [
      item({ id: 'a', kind: 'package', source: ['choco'] }),
      item({ id: 'b', kind: 'settings', category: 'ApplicationSettings' }),
      item({ id: 'c', kind: 'peripheral', category: 'Peripherals', peripheralClass: 'internal' }),
      item({ id: 'd', kind: 'folder', category: 'DataLocations', details: { path: 'C:\\Users\\u\\AppData\\Local\\Temp\\x' } }),
      item({ id: 'e', kind: 'settings', settingsSafe: false, details: { reason: 'holds machine keys' } }),
      item({ id: 'f', kind: 'mystery' }),
    ];
    const out = classify(items, rules);
    expect(out.map((p) => p.disposition)).toEqual(['ReinstallFresh', 'Migrate', 'Skip', 'Skip', 'Manual', 'Manual']);
    expect(out.every((p) => p.rationale.length > 0)).toBe(true);
    expect(out[4]?.rationale).toContain('holds machine keys');
    expect(classify(items, rules)).toEqual(out);
  });

  it('marks OS-protected secrets Manual', () => {
    const [p] = classify(
      [item({ kind: 'secret', secretRef: { name: 'n', type: 't', sourcePath: 'p' }, details: { osProtected: true } })],
      rules,
    );
    expect(p?.disposition).toBe('Manual');
  });
});

describe('overrides', () => {
  it('takes precedence and can be reset', () => {
    const it1 = item({ id: 'a' });
    const [p] = classify([it1], rules);
    if (!p) throw new Error('no proposal');
    const o = setOverride({}, 'a', { disposition: 'Skip' });
    expect(effective(it1, p, o)).toBe('Skip');
    expect(effective(it1, p, resetOverride(o, 'a'))).toBe(p.disposition);
  });
});
