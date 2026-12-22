import { useCallback, useEffect, useRef, useState } from 'react';
import { api, EMPTY_RESTORE_OPTIONS, errorText, type Act, type Inventory, type RestoreOptions, type Status } from './api.js';
import { CollectorPanel } from './views/CollectorPanel.js';
import { CoverageView } from './views/CoverageView.js';
import { ItemsView } from './views/ItemsView.js';
import { OverviewView } from './views/OverviewView.js';
import { PeripheralsView } from './views/PeripheralsView.js';
import { ProgressPanel } from './views/ProgressPanel.js';
import { PlanView } from './views/PlanView.js';
import { SecretsView } from './views/SecretsView.js';
import { SettingsDiscoveryView } from './views/SettingsDiscoveryView.js';
import { VerifyView } from './views/VerifyView.js';

const VIEWS = [
  ['overview', 'Overview'],
  ['items', 'Items'],
  ['coverage', 'Coverage'],
  ['peripherals', 'Peripherals'],
  ['settings', 'Settings discovery'],
  ['secrets', 'Secrets'],
  ['plan', 'Plan and Run'],
  ['verify', 'Verify'],
] as const;
type ViewId = (typeof VIEWS)[number][0];

export function App(): JSX.Element {
  const [view, setView] = useState<ViewId>('overview');
  const [status, setStatus] = useState<Status>();
  const [inv, setInv] = useState<Inventory>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [manifestPath, setManifestPath] = useState('');
  const [restoreOptions, setRestoreOptions] = useState<RestoreOptions>(EMPTY_RESTORE_OPTIONS);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const s = await api<Status>('GET', '/api/status');
      setStatus(s);
      if (s.manifestLoaded) setInv(await api<Inventory>('GET', '/api/inventory'));
      else setInv(undefined);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Runs a server action, reports the outcome in the live region, then reloads the inventory. */
  const act: Act = useCallback(
    async (label, fn) => {
      setBusy(true);
      setError('');
      setMessage(`${label}…`);
      try {
        const done = await fn();
        setMessage(done || `${label}: done.`);
      } catch (e) {
        setMessage('');
        setError(`${label} failed: ${errorText(e)}`);
      } finally {
        setBusy(false);
        await refresh();
      }
    },
    [refresh],
  );

  const choose = (id: ViewId): void => {
    setView(id);
    // Move focus to the new view's heading so keyboard and screen reader users land on it.
    window.setTimeout(() => headingRef.current?.focus(), 0);
  };

  const audit = (): Promise<void> =>
    act('Audit', async () => {
      const r = await api<{ itemCount: number; warnings: string[] }>('POST', '/api/audit', {});
      return `Audit finished: ${r.itemCount} items.${r.warnings.length ? ` ${r.warnings.length} warning(s).` : ''}`;
    });
  const load = (): Promise<void> =>
    act('Load Manifest', async () => {
      const r = await api<{ itemCount: number }>('POST', '/api/manifest/load', manifestPath ? { path: manifestPath } : {});
      return `Loaded ${r.itemCount} items.`;
    });
  const save = (): Promise<void> =>
    act('Save Manifest', async () => {
      const r = await api<{ path: string }>('POST', '/api/manifest/save', manifestPath ? { path: manifestPath } : {});
      return `Saved to ${r.path}.`;
    });

  const common = { inv, act, refresh, busy };

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <header>
        <h1>Laptop Migration Toolkit</h1>
        {status?.warning && (
          <p role="alert" className="banner warn">
            <strong>Unsupported operating system.</strong> {status.warning}
          </p>
        )}
        <form
          className="toolbar"
          aria-label="Audit and Manifest"
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
        >
          <button type="button" onClick={() => void audit()} disabled={busy}>
            Run audit
          </button>
          <label>
            Manifest path
            <input value={manifestPath} onChange={(e) => setManifestPath(e.target.value)} placeholder="Server default" />
          </label>
          <button type="submit" disabled={busy}>
            Load Manifest
          </button>
          <button type="button" onClick={() => void save()} disabled={busy || !status?.manifestLoaded}>
            Save Manifest
          </button>
        </form>
        <div role="status" aria-live="polite" className="message">
          {message}
        </div>
        <ProgressPanel busy={busy} />
        {error && (
          <p role="alert" className="banner error">
            {error}
          </p>
        )}
        <nav aria-label="Views">
          <ul className="tabs">
            {VIEWS.map(([id, label]) => (
              <li key={id}>
                <button type="button" aria-current={view === id ? 'page' : undefined} onClick={() => choose(id)}>
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main id="main">
        <h2 ref={headingRef} tabIndex={-1}>
          {VIEWS.find(([id]) => id === view)?.[1]}
        </h2>
        {!inv && view !== 'plan' && (
          <p>No Manifest is loaded. Run an audit, or load a saved Manifest, to begin.</p>
        )}
        {inv && view === 'overview' && (
          <>
            <CollectorPanel report={inv.collectorReport} />
            <OverviewView inv={inv} />
          </>
        )}
        {inv && view === 'items' && <ItemsView {...common} inv={inv} />}
        {inv && view === 'coverage' && <CoverageView act={act} />}
        {inv && view === 'peripherals' && <PeripheralsView {...common} inv={inv} />}
        {inv && view === 'settings' && <SettingsDiscoveryView act={act} />}
        {inv && view === 'secrets' && <SecretsView inv={inv} act={act} />}
        {view === 'plan' && <PlanView inv={inv} act={act} busy={busy} options={restoreOptions} onOptions={setRestoreOptions} />}
        {inv && view === 'verify' && <VerifyView inv={inv} act={act} options={restoreOptions} onOptions={setRestoreOptions} />}
      </main>
    </>
  );
}
