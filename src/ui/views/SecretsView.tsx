import { useState } from 'react';
import { api, type Act, type Inventory } from '../api.js';

interface ExportResult {
  path: string;
  exported: number;
  skipped: string[];
}

interface PayloadResult {
  path: string;
  copied: { itemId: string; name: string; target: string }[];
  skipped: { itemId: string; name: string; reason: string }[];
}

export function SecretsView({ inv, act }: { inv: Inventory; act: Act }): JSX.Element {
  const [destination, setDestination] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [payloadDest, setPayloadDest] = useState('');
  const refs = inv.items.flatMap((r) => (r.item.secretRef ? [{ id: r.item.id, ref: r.item.secretRef }] : []));
  const mismatch = confirm !== '' && confirm !== passphrase;
  const ready = destination.trim() !== '' && passphrase !== '' && passphrase === confirm;

  return (
    <>
      <section aria-labelledby="sec-list">
        <h3 id="sec-list">Secrets found</h3>
        <p>Only names, types and source paths are shown. Values are never displayed or logged.</p>
        {refs.length === 0 ? (
          <p>No secrets were found.</p>
        ) : (
          <table>
            <caption className="sr-only">Secret references</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Type</th>
                <th scope="col">Source path</th>
              </tr>
            </thead>
            <tbody>
              {refs.map(({ id, ref }) => (
                <tr key={id}>
                  <th scope="row">{ref.name}</th>
                  <td>{ref.type}</td>
                  <td>{ref.sourcePath}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="payload-export">
        <h3 id="payload-export">Export payload files</h3>
        <p>Copies the settings, fonts, hosts file and registry keys that the plan restores into a folder you choose. Secrets are not included. Secrets go in the encrypted bundle.</p>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void act('Export payload files', async () => {
              const r = await api<PayloadResult>('POST', '/api/payload/export', { destinationPath: payloadDest.trim() });
              return `Copied ${r.copied.length} item(s) to ${r.path}.${r.skipped.length ? ` Skipped: ${r.skipped.map((s) => `${s.name} (${s.reason})`).join('; ')}.` : ''}`;
            });
          }}
        >
          <label>
            Destination folder (absolute path)
            <input value={payloadDest} onChange={(e) => setPayloadDest(e.target.value)} placeholder="E:\migration\payload" />
          </label>
          <button type="submit" disabled={payloadDest.trim() === ''}>
            Export payload files
          </button>
        </form>
      </section>

      <section aria-labelledby="sec-export">
        <h3 id="sec-export">Export Secret Bundle</h3>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void act('Export Secret Bundle', async () => {
              const r = await api<ExportResult>('POST', '/api/secrets/export', {
                destinationPath: destination.trim(),
                passphrase,
              });
              setPassphrase('');
              setConfirm('');
              return `Exported ${r.exported} secret(s) to ${r.path}.${r.skipped.length ? ` Could not read: ${r.skipped.join(', ')}.` : ''}`;
            });
          }}
        >
          <label>
            Destination file (absolute path)
            <input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="E:\migration\secrets.lmtsb" />
          </label>
          <label>
            Passphrase
            <input type="password" autoComplete="new-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
          </label>
          <label>
            Confirm passphrase
            <input
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              aria-invalid={mismatch}
              aria-describedby={mismatch ? 'pw-mismatch' : undefined}
            />
          </label>
          {mismatch && (
            <p id="pw-mismatch" role="alert">
              The passphrases do not match.
            </p>
          )}
          <button type="submit" disabled={!ready}>
            Export encrypted bundle
          </button>
        </form>
      </section>
    </>
  );
}
