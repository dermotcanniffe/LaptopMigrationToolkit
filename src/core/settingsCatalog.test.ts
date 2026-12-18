import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  catalogItems,
  discoverCandidates,
  loadSettingsCatalog,
  parseSettingsCatalog,
  saveConfirmedCandidate,
} from './settingsCatalog.js';

const catalog = parseSettingsCatalog(`
entries:
  - app: Foo
    match: '^foo'
    locations:
      - { path: 'C:\\foo\\a', safeToCopy: true, note: n }
      - { registryKey: 'HKCU:\\Software\\Foo', safeToCopy: false }
`);

describe('catalogItems', () => {
  it('creates items only for installed apps and existing locations', () => {
    const items = catalogItems([{ name: 'Foo 1.0' }, { name: 'Bar' }], catalog, (p) => p === 'C:\\foo\\a');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'settings', category: 'ApplicationSettings', settingsSafe: true });
  });

  it('creates nothing when the app is not installed', () => {
    expect(catalogItems([{ name: 'Bar' }], catalog, () => true)).toEqual([]);
  });

  it('carries safeToCopy false through to settingsSafe', () => {
    const items = catalogItems([{ name: 'Foo' }], catalog, () => true);
    expect(items.map((i) => i.settingsSafe)).toEqual([true, false]);
  });
});

describe('discoverCandidates', () => {
  it('returns only directories modified after the install date', () => {
    const out = discoverCandidates({ name: 'X', installDate: '2024-01-10' }, [
      { path: 'old', modified: '2024-01-01' },
      { path: 'new', modified: '2024-02-01' },
    ]);
    expect(out.map((c) => c.path)).toEqual(['new']);
    expect(out[0]?.verified).toBe(false);
  });
});

describe('shipped catalog and user extension', () => {
  it('loads the shipped catalog with the seeded apps', () => {
    const c = loadSettingsCatalog('catalog/settings.yaml');
    expect(c.entries.length).toBeGreaterThanOrEqual(17);
  });

  it('saves a confirmed candidate and reads it back after the shipped entries', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'lmt-')), 'catalog.user');
    saveConfirmedCandidate(dir, { name: 'Acme Tool' }, { path: 'C:\\acme' }, { safeToCopy: true });
    saveConfirmedCandidate(dir, { name: 'Acme Tool' }, { path: 'C:\\acme' });
    const c = loadSettingsCatalog('catalog/settings.yaml', dir);
    const last = c.entries[c.entries.length - 1];
    expect(last?.app).toBe('Acme Tool');
    expect(last?.locations).toHaveLength(1);
    expect(readFileSync(join(dir, 'settings.user.yaml'), 'utf8')).toContain('C:\\acme');
    expect(catalogItems([{ name: 'Acme Tool' }], c, () => true)).toHaveLength(1);
  });
});
