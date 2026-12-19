import { useEffect, useState } from 'react';
import { api, errorText, type Act } from '../api.js';

interface AppEntry {
  itemId: string;
  name: string;
  installDate: string;
}

interface Candidate {
  path: string;
  modified: string;
  verified: false;
}

interface ConfirmResult {
  added: { id: string; name: string }[];
  catalogFile: string;
}

/** First word of the app name, used to narrow the candidate list. */
function defaultFilter(name: string): string {
  return name.split(/[\s\-_.]+/).find((w) => w.length > 2) ?? '';
}

export function SettingsDiscoveryView({ act }: { act: Act }): JSX.Element {
  const [apps, setApps] = useState<AppEntry[]>();
  const [selected, setSelected] = useState<AppEntry>();
  const [candidates, setCandidates] = useState<Candidate[]>();
  const [filter, setFilter] = useState('');
  const [appFilter, setAppFilter] = useState('');
  const [safe, setSafe] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api<{ apps: AppEntry[] }>('GET', '/api/settings/apps')
      .then((r) => setApps(r.apps))
      .catch((e: unknown) => setError(errorText(e)));
  }, []);

  const pick = (a: AppEntry): void => {
    setSelected(a);
    setCandidates(undefined);
    setFilter(defaultFilter(a.name));
    setError('');
    setLoading(true);
    api<{ candidates: Candidate[] }>('GET', `/api/settings/candidates?itemId=${encodeURIComponent(a.itemId)}`)
      .then((r) => setCandidates(r.candidates))
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setLoading(false));
  };

  const confirm = (a: AppEntry, c: Candidate): void => {
    void act('Confirm settings location', async () => {
      const r = await api<ConfirmResult>('POST', '/api/settings/confirm', {
        itemId: a.itemId,
        path: c.path,
        safeToCopy: safe[c.path] === true,
      });
      setApps((list) => list?.filter((x) => x.itemId !== a.itemId));
      setSelected(undefined);
      setCandidates(undefined);
      return `Recorded ${c.path} for ${a.name} in ${r.catalogFile}.`;
    });
  };

  const shownApps = (apps ?? []).filter((a) => a.name.toLowerCase().includes(appFilter.toLowerCase()));
  const shown = (candidates ?? []).filter((c) => c.path.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <p>
        These installed applications are not in the Settings Catalog. For each one, the Toolkit lists folders in your
        AppData folders that changed after the application was installed. They are unverified candidates, so check each
        one before you confirm it. A confirmed location is saved in <code>catalog.user/settings.user.yaml</code> and
        added to the inventory.
      </p>
      {error && <p role="alert">{error}</p>}

      <section aria-labelledby="disc-apps">
        <h3 id="disc-apps">Applications without a catalog entry{apps ? ` (${apps.length})` : ''}</h3>
        {!apps ? (
          <p>Loading.</p>
        ) : apps.length === 0 ? (
          <p>Every installed application with an install date has a catalog entry.</p>
        ) : (
          <>
            <label>
              Filter applications
              <input value={appFilter} onChange={(e) => setAppFilter(e.target.value)} />
            </label>
            <ul className="checklist">
              {shownApps.map((a) => (
                <li key={a.itemId}>
                  <button type="button" onClick={() => pick(a)} aria-pressed={selected?.itemId === a.itemId}>
                    {a.name}
                  </button>{' '}
                  <span>installed {a.installDate}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {selected && (
        <section aria-labelledby="disc-cand">
          <h3 id="disc-cand">Candidate locations for {selected.name}</h3>
          <p role="note">Unverified candidates. They are folders modified after {selected.installDate}, not known settings locations.</p>
          <label>
            Show only paths containing
            <input value={filter} onChange={(e) => setFilter(e.target.value)} />
          </label>
          {loading ? (
            <p>Searching.</p>
          ) : shown.length === 0 ? (
            <p>No candidates match. Clear the filter to see all {candidates?.length ?? 0}.</p>
          ) : (
            <table>
              <caption className="sr-only">Unverified candidate settings locations</caption>
              <thead>
                <tr>
                  <th scope="col">Location</th>
                  <th scope="col">Modified</th>
                  <th scope="col">Status</th>
                  <th scope="col">Safe to copy</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.path}>
                    <th scope="row">
                      <code>{c.path}</code>
                    </th>
                    <td>{c.modified.slice(0, 10)}</td>
                    <td>Unverified candidate</td>
                    <td>
                      <label className="inline">
                        <input
                          type="checkbox"
                          checked={safe[c.path] === true}
                          onChange={(e) => setSafe({ ...safe, [c.path]: e.target.checked })}
                        />
                        <span>Safe to copy</span>
                      </label>
                    </td>
                    <td>
                      <button type="button" onClick={() => confirm(selected, c)} aria-label={`Confirm ${c.path} for ${selected.name}`}>
                        Confirm
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}
