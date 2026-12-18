import { useState } from 'react';
import { DISPOSITIONS, type Disposition } from '../../core/types.js';
import { api, DISPOSITION_LABELS, type Act, type Inventory, type Row } from '../api.js';

interface Annotation {
  note?: string;
  url?: string;
  disposition?: Disposition;
}

function annotationOf(r: Row): Annotation {
  const a = r.item.details['annotation'];
  return a && typeof a === 'object' ? (a as Annotation) : {};
}

function text(r: Row, key: string): string {
  const v = r.item.details[key];
  return typeof v === 'string' ? v : '';
}

function AnnotationForm({ row, act }: { row: Row; act: Act }): JSX.Element {
  const saved = annotationOf(row);
  const [note, setNote] = useState(saved.note ?? '');
  const [url, setUrl] = useState(saved.url ?? '');
  const [disposition, setDisposition] = useState<Disposition | ''>(saved.disposition ?? row.override?.disposition ?? '');
  const id = row.item.id;
  return (
    <form
      className="annotation"
      aria-label={`Notes for ${row.item.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        void act(`Save notes for ${row.item.name}`, async () => {
          await api('PATCH', `/api/peripherals/${encodeURIComponent(id)}/annotation`, {
            ...(note ? { note } : {}),
            ...(url ? { url } : {}),
            ...(disposition ? { disposition } : {}),
          });
        });
      }}
    >
      <label>
        Note
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      </label>
      <label>
        Driver or software download URL
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
      </label>
      <label>
        Disposition
        <select value={disposition} onChange={(e) => setDisposition(e.target.value as Disposition | '')}>
          <option value="">Use proposal ({DISPOSITION_LABELS[row.proposal?.disposition ?? row.disposition]})</option>
          {DISPOSITIONS.map((d) => (
            <option key={d} value={d}>
              {DISPOSITION_LABELS[d]}
            </option>
          ))}
        </select>
      </label>
      <button type="submit">Save</button>
    </form>
  );
}

export function PeripheralsView({ inv, act }: { inv: Inventory; act: Act }): JSX.Element {
  const [tab, setTab] = useState<'personal' | 'internal'>('personal');
  const devices = inv.items.filter((r) => r.item.kind === 'peripheral');
  const personal = devices.filter((r) => r.item.peripheralClass !== 'internal');
  const internal = devices.filter((r) => r.item.peripheralClass === 'internal');
  const shown = tab === 'personal' ? personal : internal;
  const catalogItems = inv.items.filter(
    (r) => r.item.category === 'Peripherals' && r.item.kind !== 'peripheral',
  );

  return (
    <>
      <div role="group" aria-label="Peripheral class" className="tabs">
        <button type="button" aria-pressed={tab === 'personal'} onClick={() => setTab('personal')}>
          Personal ({personal.length})
        </button>
        <button type="button" aria-pressed={tab === 'internal'} onClick={() => setTab('internal')}>
          Internal ({internal.length})
        </button>
      </div>
      <p>
        {tab === 'personal'
          ? 'Devices you plug in or pair. Add a note, a download URL and a Disposition for any device the catalog does not know.'
          : 'Built-in hardware of this laptop. Drivers are skipped.'}
      </p>
      {shown.length === 0 ? (
        <p>No {tab} peripherals.</p>
      ) : (
        <ul className="cards">
          {shown.map((r) => (
            <li key={r.item.id}>
              <h3>{r.item.name}</h3>
              <p>
                {text(r, 'bus') || 'device'}, vendor {text(r, 'vendorId') || 'unknown'}, product {text(r, 'productId') || 'unknown'}
                {r.item.details['connected'] === true ? ', connected now' : ', not connected'}.
              </p>
              <p>Disposition: {DISPOSITION_LABELS[r.disposition]}</p>
              {tab === 'personal' && <AnnotationForm row={r} act={act} />}
            </li>
          ))}
        </ul>
      )}
      {tab === 'personal' && catalogItems.length > 0 && (
        <section aria-labelledby="pcat-h">
          <h3 id="pcat-h">Companion software and settings from the Peripheral Catalog</h3>
          <ul>
            {catalogItems.map((r) => (
              <li key={r.item.id}>
                {r.item.name} ({DISPOSITION_LABELS[r.disposition]})
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
