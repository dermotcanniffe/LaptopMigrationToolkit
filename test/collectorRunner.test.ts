import { describe, expect, it } from 'vitest';
import { runCollectors, toCollectorReport } from '../src/runner/index.js';
import type { CollectorDef, ProcessExec } from '../src/runner/index.js';

const item = {
  id: 'a',
  kind: 'package',
  category: 'Packages',
  name: 'x',
  source: ['choco'],
  details: {},
};
const def = (id: string, requiresAdmin = false): CollectorDef => ({
  id,
  category: 'Packages',
  script: `${id}.ps1`,
  requiresAdmin,
});
const ok = { exitCode: 0, stderr: '', timedOut: false };

const exec: ProcessExec = async (script) => {
  if (script === 'bad.ps1') return { ...ok, exitCode: 1, stdout: '', stderr: 'boom' };
  if (script === 'slow.ps1') return { ...ok, exitCode: null, stdout: '', timedOut: true };
  if (script === 'junk.ps1') return { ...ok, stdout: 'not json' };
  if (script === 'throw.ps1') throw new Error('spawn failed');
  return { ...ok, stdout: JSON.stringify([item]) };
};

describe('runCollectors', () => {
  it('isolates failures and runs only selected Collectors', async () => {
    const defs = ['good', 'bad', 'slow', 'junk', 'throw', 'skipped'].map((i) => def(i));
    const res = await runCollectors(defs, ['good', 'bad', 'slow', 'junk', 'throw'], exec);
    expect(res.map((r) => [r.id, r.status])).toEqual([
      ['good', 'ok'],
      ['bad', 'failed'],
      ['slow', 'failed'],
      ['junk', 'failed'],
      ['throw', 'failed'],
    ]);
    expect(res[0]?.items).toHaveLength(1);
    expect(res.slice(1).every((r) => r.error && r.items.length === 0)).toBe(true);
  });

  it('runs all Collectors when no selection is given', async () => {
    expect(await runCollectors([def('a'), def('b')], undefined, exec)).toHaveLength(2);
  });

  it('flags admin Collectors as partial when not elevated', async () => {
    const [r] = await runCollectors([def('a', true)], undefined, exec);
    expect(r?.status).toBe('partial');
    expect(r?.warning).toBeTruthy();
    const [e] = await runCollectors([def('a', true)], undefined, exec, { elevated: true });
    expect(e?.status).toBe('ok');
  });

  it('builds the per-Collector report', async () => {
    const res = await runCollectors([def('good'), def('bad')], undefined, exec);
    const report = toCollectorReport(res);
    expect(report[0]).toMatchObject({ id: 'good', status: 'ok', count: 1 });
    expect(report[1]?.error).toContain('boom');
  });
});

describe('runCollectors progress', () => {
  it('reports a start and a finish for each selected Collector', async () => {
    const events: string[] = [];
    await runCollectors([def('a'), def('b'), def('c')], ['a', 'c'], exec, {
      onProgress: (e) => events.push(`${e.type}:${e.id}:${e.index}/${e.total}`),
    });
    expect(events).toEqual(['start:a:1/2', 'finish:a:1/2', 'start:c:2/2', 'finish:c:2/2']);
  });
});
