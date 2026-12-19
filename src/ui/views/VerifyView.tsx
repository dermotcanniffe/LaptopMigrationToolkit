import { useState } from 'react';
import { api, restoreBody, type Act, type Inventory, type RestoreOptions, type VerifyReport } from '../api.js';
import { RestoreFields } from './RestoreFields.js';

interface Props {
  inv: Inventory;
  act: Act;
  options: RestoreOptions;
  onOptions: (next: RestoreOptions) => void;
}

export function VerifyView({ inv, act, options, onOptions }: Props): JSX.Element {
  const [checklist, setChecklist] = useState<Record<string, boolean>>({});
  const [report, setReport] = useState<VerifyReport>();
  const manual = inv.items.filter((r) => r.disposition === 'Manual');

  const run = (): void => {
    void act('Verify', async () => {
      const r = await api<VerifyReport>('POST', '/api/verify', { checklist });
      setReport(r);
      const missing = r.entries.filter((e) => e.status === 'missing').length;
      return r.complete ? 'Migration is complete.' : `Verification finished: ${missing} missing item(s).`;
    });
  };

  const missing = report?.entries.filter((e) => e.status === 'missing') ?? [];

  const rerunMissing = (): void => {
    void act('Re-run missing items', async () => {
      const r = await api<{ state: { steps: Record<string, string> } }>(
        'POST',
        '/api/restore',
        restoreBody(options, false, missing.map((m) => m.itemId)),
      );
      onOptions({ ...options, passphrase: '' });
      const failed = Object.values(r.state.steps).filter((s) => s === 'failed').length;
      return `Re-ran the steps for ${missing.length} missing item(s). ${failed} step(s) are marked failed. Run verification again to check.`;
    });
  };

  return (
    <>
      <p>Run this on the Target Device. It audits the device and compares the result with the Manifest.</p>
      <section aria-labelledby="man-h">
        <h3 id="man-h">Manual items ({manual.length})</h3>
        {manual.length === 0 ? (
          <p>No manual items.</p>
        ) : (
          <ul className="checklist">
            {manual.map((r) => (
              <li key={r.item.id}>
                <label className="inline">
                  <input
                    type="checkbox"
                    checked={checklist[r.item.id] === true}
                    onChange={(e) => setChecklist({ ...checklist, [r.item.id]: e.target.checked })}
                  />
                  <span>
                    <strong>{r.item.name}</strong>
                    {r.checklist ? `: ${r.checklist}` : ''}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>
      <button type="button" onClick={run}>
        Run verification
      </button>

      {report && (
        <section aria-labelledby="rep-h">
          <h3 id="rep-h">Report</h3>
          <p role="status" className={report.complete ? 'banner ok' : 'banner warn'}>
            {report.complete ? 'The migration is complete.' : 'The migration is not complete yet.'}
          </p>
          {missing.length > 0 && (
            <>
              <p>Missing: {missing.map((m) => m.name).join(', ')}.</p>
              <RestoreFields options={options} onChange={onOptions} />
              <button type="button" onClick={rerunMissing}>
                Re-run only the missing items
              </button>
              <p>Re-runs just the restore steps for the items above, then verify again.</p>
            </>
          )}
          <table>
            <caption className="sr-only">Verification results</caption>
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Status</th>
                <th scope="col">Note</th>
              </tr>
            </thead>
            <tbody>
              {report.entries.map((e) => (
                <tr key={e.itemId}>
                  <th scope="row">{e.name}</th>
                  <td>{e.status}</td>
                  <td>{e.note ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
