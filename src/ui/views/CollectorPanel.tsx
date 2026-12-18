import type { CollectorReportEntry } from '../../core/types.js';

/** Collector failures and partial-result warnings from the latest audit, plus the full report. */
export function CollectorPanel({ report }: { report: CollectorReportEntry[] }): JSX.Element {
  const problems = report.filter((r) => r.status !== 'ok');
  return (
    <section aria-labelledby="collectors-h">
      <h3 id="collectors-h">Collectors</h3>
      {problems.length === 0 ? (
        <p>All {report.length} collectors finished without problems.</p>
      ) : (
        <div role="alert" className="banner warn">
          <p>
            <strong>{problems.length} collector(s) did not finish cleanly.</strong>
          </p>
          <ul>
            {problems.map((r) => (
              <li key={r.id}>
                <strong>{r.id}</strong>: {r.status === 'failed' ? 'failed' : 'partial result'}
                {r.error ? `. ${r.error}` : ''}
                {r.warning ? `. ${r.warning}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      <table>
        <caption>Collector results</caption>
        <thead>
          <tr>
            <th scope="col">Collector</th>
            <th scope="col">Status</th>
            <th scope="col">Items</th>
            <th scope="col">Duration</th>
          </tr>
        </thead>
        <tbody>
          {report.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.id}</th>
              <td>{r.status}</td>
              <td>{r.count}</td>
              <td>{Math.round(r.durationMs)} ms</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
