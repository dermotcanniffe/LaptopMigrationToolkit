import { useEffect, useState } from 'react';
import { api } from '../api.js';
export interface Progress {
  active: boolean;
  kind?: 'audit' | 'verify';
  total: number;
  done: number;
  current?: string;
  elapsedMs: number;
  finished: { id: string; status: string; count: number; durationMs: number }[];
}
/** Polls the server while `busy` and shows which Collector is running and which have finished. */
export function ProgressPanel({ busy }: { busy: boolean }): JSX.Element | null {
  const [p, setP] = useState<Progress>();
  useEffect(() => {
    if (!busy) return undefined;
    let stop = false;
    const tick = async (): Promise<void> => {
      try {
        const next = await api<Progress>('GET', '/api/progress');
        if (!stop) setP(next);
      } catch {
        // The poll is best effort. The action's own result reports errors.
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 750);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [busy]);
  if (!busy || !p?.active) return null;
  const secs = Math.round(p.elapsedMs / 1000);
  return (
    <section className="progress" aria-label="Collector progress">
      <p>
        <strong>{p.kind === 'verify' ? 'Verifying' : 'Auditing'}:</strong>{' '}
        {p.current ? `running ${p.current}` : 'starting'}
        {p.total > 0 ? ` (${p.done} of ${p.total} finished)` : ''}, {secs} s elapsed
      </p>
      <progress max={p.total || 1} value={p.done} aria-label="Collectors finished" />
      {p.finished.length > 0 && (
        <ul>
          {p.finished.map((f) => (
            <li key={f.id}>
              {f.id}: {f.status}, {f.count} items, {(f.durationMs / 1000).toFixed(1)} s
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
