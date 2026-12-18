import { useCallback, useEffect, useState } from 'react';
import type { CoverageDecision } from '../../core/types.js';
import { api, errorText, formatBytes, type Act, type CoverageReport } from '../api.js';

const DECISION_LABELS: Record<CoverageDecision, string> = {
  Migrate: 'Migrate',
  Skip: 'Skip',
  BackedUpElsewhere: 'Already backed up elsewhere',
};
const RISK_LABELS = {
  dirty: 'Uncommitted changes',
  unpushed: 'Unpushed commits',
  stash: 'Stashes',
  noRemote: 'No remote',
} as const;

export function CoverageView({ act }: { act: Act }): JSX.Element {
  const [driveRoot, setDriveRoot] = useState('');
  const [report, setReport] = useState<CoverageReport>();
  const [error, setError] = useState('');

  const load = useCallback(async (root: string): Promise<void> => {
    try {
      setReport(await api<CoverageReport>('GET', `/api/coverage?driveRoot=${encodeURIComponent(root)}`));
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    void load('');
  }, [load]);

  const decide = (path: string, decision: CoverageDecision): void => {
    void act(`Record decision for ${path}`, async () => {
      await api('POST', '/api/coverage/decision', { path, decision });
      await load(driveRoot);
    });
  };

  return (
    <>
      <form
        className="toolbar"
        aria-label="Google Drive sync root"
        onSubmit={(e) => {
          e.preventDefault();
          void load(driveRoot);
        }}
      >
        <label>
          Google Drive sync root
          <input value={driveRoot} onChange={(e) => setDriveRoot(e.target.value)} placeholder="G:\My Drive" />
        </label>
        <button type="submit">Update report</button>
      </form>
      {error && (
        <p role="alert" className="banner error">
          {error}
        </p>
      )}
      {report && (
        <>
          <section aria-labelledby="repos-h">
            <h3 id="repos-h">Git repositories</h3>
            {report.repos.length === 0 ? (
              <p>No repositories were found.</p>
            ) : (
              <table>
                <caption className="sr-only">Git repositories and their risk</caption>
                <thead>
                  <tr>
                    <th scope="col">Path</th>
                    <th scope="col">Remote</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {report.repos.map((r) => (
                    <tr key={r.path}>
                      <th scope="row">{r.path}</th>
                      <td>{r.remote ?? 'none'}</td>
                      <td>
                        {r.risk.length === 0 ? (
                          'Safe'
                        ) : (
                          <strong>At risk: {r.risk.map((k) => RISK_LABELS[k]).join(', ')}</strong>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section aria-labelledby="unc-h">
            <h3 id="unc-h">Uncovered folders</h3>
            <p>
              Folders that are neither in a safe repository nor under the Drive root. Total size:{' '}
              {formatBytes(report.uncoveredSizeBytes)}.
            </p>
            {report.uncovered.length === 0 ? (
              <p>No uncovered folders.</p>
            ) : (
              <table>
                <caption className="sr-only">Uncovered folders and decisions</caption>
                <thead>
                  <tr>
                    <th scope="col">Folder</th>
                    <th scope="col">Size</th>
                    <th scope="col">Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {report.uncovered.map((f) => (
                    <tr key={f.path}>
                      <th scope="row">{f.path}</th>
                      <td>{formatBytes(f.sizeBytes)}</td>
                      <td>
                        <label>
                          <span className="sr-only">Decision for {f.path}</span>
                          <select
                            value={report.decisions[f.path] ?? ''}
                            onChange={(e) => decide(f.path, e.target.value as CoverageDecision)}
                          >
                            <option value="" disabled>
                              Undecided
                            </option>
                            {(Object.keys(DECISION_LABELS) as CoverageDecision[]).map((d) => (
                              <option key={d} value={d}>
                                {DECISION_LABELS[d]}
                              </option>
                            ))}
                          </select>
                        </label>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </>
  );
}
