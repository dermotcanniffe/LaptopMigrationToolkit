import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultCollectors } from '../src/server/collectors.js';

const root = process.cwd();
const dir = join(root, 'powershell', 'collectors');

describe('shipped Collector definitions', () => {
  const defs = defaultCollectors(root);

  it('lists exactly the Collector scripts on disk', () => {
    const scripts = readdirSync(dir)
      .filter((f) => f.endsWith('.ps1') && f !== '_common.ps1')
      .map((f) => f.replace(/\.ps1$/, ''))
      .sort();
    expect(defs.map((d) => d.id).sort()).toEqual(scripts);
  });

  it('declares the Category its script emits', () => {
    for (const d of defs) {
      const text = readFileSync(join(dir, `${d.id}.ps1`), 'utf8');
      const emitted = new Set([...text.matchAll(/-Category '(\w+)'/g)].map((m) => m[1]));
      expect(emitted.size, `${d.id} emits no Category`).toBeGreaterThan(0);
      expect([...emitted], d.id).toEqual([d.category]);
    }
  });

  it('marks scheduled-tasks as needing administrator rights and no other Collector', () => {
    expect(defs.filter((d) => d.requiresAdmin).map((d) => d.id)).toEqual(['scheduled-tasks']);
  });
});
