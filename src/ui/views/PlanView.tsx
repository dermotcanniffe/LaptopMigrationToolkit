import { useState } from 'react';
import { api, ApiError, errorText, type Act, type Inventory, type Plan, type RunState } from '../api.js';

interface Props {
  inv: Inventory | undefined;
  act: Act;
  busy: boolean;
}

export function PlanView({ inv, act, busy }: Props): JSX.Element {
  const [plan, setPlan] = useState<Plan>();
  const [run, setRun] = useState<RunState>();
  const [allowAdmin, setAllowAdmin] = useState(false);
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState('');
  const [payloadPath, setPayloadPath] = useState('');
  const [bundlePath, setBundlePath] = useState('');
  const [passphrase, setPassphrase] = useState('');

  if (!inv) return <p>No Manifest is loaded. Run an audit, or load a saved Manifest, to begin.</p>;

  const adminSteps = plan?.steps.filter((s) => s.requiresAdmin) ?? [];
  const nameOf = (itemId: string): string => inv.items.find((r) => r.item.id === itemId)?.item.name ?? itemId;

  const build = (): void => {
    void act('Build plan', async () => {
      try {
        const p = await api<Plan>('POST', '/api/plan');
        setPlan(p);
        setNote('');
        return `Plan built: ${p.steps.length} step(s), ${p.checklist.length} manual item(s).`;
      } catch (e) {
        setPlan(undefined);
        if (e instanceof ApiError && Array.isArray(e.body['cycle'])) {
          setNote(`Dependency cycle among: ${(e.body['cycle'] as string[]).map(nameOf).join(', ')}. No plan was produced.`);
        }
        throw e;
      }
    });
  };

  const start = (dryRun: boolean): void => {
    setRunning(true);
    void act(dryRun ? 'Dry run' : 'Run plan', async () => {
      try {
        const r = await api<{ state: RunState; paused: boolean }>('POST', '/api/restore', {
          dryRun,
          allowAdmin,
          ...(payloadPath.trim() ? { payloadPath: payloadPath.trim() } : {}),
          ...(bundlePath.trim() && passphrase ? { bundlePath: bundlePath.trim(), passphrase } : {}),
        });
        if (!dryRun) setPassphrase('');
        setRun(r.state);
        const counts = Object.values(r.state.steps).reduce<Record<string, number>>((acc, s) => {
          acc[s] = (acc[s] ?? 0) + 1;
          return acc;
        }, {});
        const summary = Object.entries(counts)
          .map(([k, v]) => `${v} ${k}`)
          .join(', ');
        return `${dryRun ? 'Dry run' : 'Run'} ${r.paused ? 'paused' : 'finished'}: ${summary || 'no steps'}.`;
      } finally {
        setRunning(false);
      }
    });
  };

  const pause = async (): Promise<void> => {
    try {
      await api('POST', '/api/restore/pause');
      setNote('Pause requested. The run stops after the current step finishes.');
    } catch (e) {
      setNote(`Pause failed: ${errorText(e)}`);
    }
  };

  return (
    <>
      <div className="toolbar" role="group" aria-label="Plan actions">
        <button type="button" onClick={build} disabled={busy}>
          Build plan
        </button>
        <button type="button" onClick={() => start(true)} disabled={busy || !plan}>
          Dry run
        </button>
        <button type="button" onClick={() => start(false)} disabled={busy || !plan}>
          Run plan
        </button>
        <button type="button" onClick={() => void pause()} disabled={!running}>
          Pause
        </button>
      </div>
      <fieldset>
        <legend>Files for the restore</legend>
        <p>Point these at the payload folder and Secret Bundle you exported from the old laptop. The bundle is opened only for a real run, and the decrypted copy is deleted afterwards.</p>
        <label>
          Payload folder (absolute path)
          <input value={payloadPath} onChange={(e) => setPayloadPath(e.target.value)} placeholder="E:\migration\payload" />
        </label>
        <label>
          Secret Bundle file (absolute path)
          <input value={bundlePath} onChange={(e) => setBundlePath(e.target.value)} placeholder="E:\migration\secrets.lmtsb" />
        </label>
        <label>
          Secret Bundle passphrase
          <input type="password" autoComplete="off" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
        </label>
      </fieldset>
      {adminSteps.length > 0 && (
        <fieldset>
          <legend>Administrator rights</legend>
          <p>{adminSteps.length} step(s) need administrator rights. A real run will not execute them unless you allow it.</p>
          <label className="inline">
            <input type="checkbox" checked={allowAdmin} onChange={(e) => setAllowAdmin(e.target.checked)} />
            Allow steps that need administrator rights
          </label>
        </fieldset>
      )}
      {note && <p role="status">{note}</p>}
      {!plan && <p>Build the plan to see its steps. A dry run shows what each step would do and changes nothing.</p>}

      {plan && (
        <>
          <section aria-labelledby="steps-h">
            <h3 id="steps-h">Restore steps ({plan.steps.length})</h3>
            <table>
              <caption className="sr-only">Restore steps in run order</caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Item</th>
                  <th scope="col">Command</th>
                  <th scope="col">Admin</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {plan.steps.map((s, i) => (
                  <tr key={s.id}>
                    <td>{i + 1}</td>
                    <th scope="row">{nameOf(s.itemId)}</th>
                    <td>
                      <code>{s.command}</code>
                    </td>
                    <td>{s.requiresAdmin ? 'Yes' : 'No'}</td>
                    <td>{run?.steps[s.id] ?? 'pending'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section aria-labelledby="check-h">
            <h3 id="check-h">Manual checklist ({plan.checklist.length})</h3>
            {plan.checklist.length === 0 ? (
              <p>No manual items.</p>
            ) : (
              <ul>
                {plan.checklist.map((c) => (
                  <li key={c.itemId}>
                    <strong>{nameOf(c.itemId)}</strong>: {c.instructions}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {run && run.log.length > 0 && (
        <section aria-labelledby="log-h">
          <h3 id="log-h">Run log</h3>
          <table>
            <caption className="sr-only">Run log</caption>
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Step</th>
                <th scope="col">Outcome</th>
                <th scope="col">Message</th>
              </tr>
            </thead>
            <tbody>
              {run.log.map((l, i) => (
                <tr key={`${l.timestamp}-${i}`}>
                  <td>{l.timestamp}</td>
                  <td>{l.stepId}</td>
                  <td>{l.outcome}</td>
                  <td>{l.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
