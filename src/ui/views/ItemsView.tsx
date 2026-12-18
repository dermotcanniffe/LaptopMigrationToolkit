import { useEffect, useMemo, useRef, useState } from 'react';
import { filterItems, type ItemFilter } from '../../core/itemView.js';
import {
  CATEGORIES,
  DISPOSITIONS,
  VERSION_POLICIES,
  type Category,
  type Disposition,
  type ImprovementFlag,
  type VersionPolicy,
} from '../../core/types.js';
import {
  api,
  CATEGORY_LABELS,
  DISPOSITION_LABELS,
  FLAG_LABELS,
  type Act,
  type FlagKind,
  type Inventory,
  type Row,
} from '../api.js';

const POLICY_LABELS: Record<VersionPolicy, string> = {
  same: 'Restore the same version',
  latest: 'Restore the latest version',
  skip: 'Skip this item',
};
const FLAG_KINDS: FlagKind[] = ['newerVersion', 'multiSource', 'unused'];

function restoreMethod(r: Row): string {
  if (r.disposition === 'Skip') return 'None (skipped)';
  if (r.disposition === 'Manual') return 'Manual checklist';
  return r.step?.command ?? 'Not planned yet';
}

function flagText(r: Row, kind: FlagKind): string {
  const i = r.item;
  switch (kind) {
    case 'newerVersion':
      return `${FLAG_LABELS[kind]}: installed ${i.installedVersion ?? '?'}, available ${i.availableVersion ?? '?'}.`;
    case 'multiSource':
      return `${FLAG_LABELS[kind]}: ${i.source.join(', ')}.`;
    case 'unused':
      return `${FLAG_LABELS[kind]}${i.lastLaunched ? ` (last launched ${i.lastLaunched})` : ''}. Consider not restoring it.`;
  }
}

interface Props {
  inv: Inventory;
  act: Act;
}

export function ItemsView({ inv, act }: Props): JSX.Element {
  const [category, setCategory] = useState<Category | ''>('');
  const [disposition, setDisposition] = useState<Disposition | ''>('');
  const [flagKind, setFlagKind] = useState<FlagKind | ''>('');
  const [text, setText] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<Disposition>('Skip');
  const [openId, setOpenId] = useState<string>();
  const panelRef = useRef<HTMLElement>(null);

  const rowById = useMemo(() => new Map(inv.items.map((r) => [r.item.id, r])), [inv]);
  const visible = useMemo(() => {
    const dispositions = Object.fromEntries(inv.items.map((r) => [r.item.id, r.disposition]));
    const flags: ImprovementFlag[] = inv.items.flatMap((r) => r.flags.map((kind) => ({ itemId: r.item.id, kind })));
    const filter: ItemFilter = {
      ...(category ? { category } : {}),
      ...(disposition ? { disposition } : {}),
      ...(flagKind ? { flag: flagKind } : {}),
      text,
    };
    const ids = new Set(
      filterItems(
        inv.items.map((r) => r.item),
        dispositions,
        flags,
        filter,
      ).map((i) => i.id),
    );
    return inv.items.filter((r) => ids.has(r.item.id));
  }, [inv, category, disposition, flagKind, text]);

  useEffect(() => {
    if (openId) panelRef.current?.focus();
  }, [openId]);

  const open = openId ? rowById.get(openId) : undefined;
  const visibleIds = visible.map((r) => r.item.id);
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const toggle = (id: string): void =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const applyBulk = (): void => {
    const ids = [...selected];
    void act(`Set ${ids.length} item(s) to ${DISPOSITION_LABELS[bulk]}`, async () => {
      for (const id of ids) {
        const prev = rowById.get(id)?.override;
        await api('PATCH', `/api/items/${encodeURIComponent(id)}`, {
          disposition: bulk,
          ...(prev?.versionPolicy ? { versionPolicy: prev.versionPolicy } : {}),
        });
      }
      setSelected(new Set());
      return `Set ${ids.length} item(s) to ${DISPOSITION_LABELS[bulk]}.`;
    });
  };

  const setOne = (r: Row, d: Disposition, policy?: VersionPolicy): void => {
    const versionPolicy = policy ?? r.override?.versionPolicy;
    void act(`Update ${r.item.name}`, async () => {
      await api('PATCH', `/api/items/${encodeURIComponent(r.item.id)}`, {
        disposition: d,
        ...(versionPolicy ? { versionPolicy } : {}),
      });
    });
  };
  const resetOne = (r: Row): void => {
    void act(`Reset ${r.item.name}`, async () => {
      await api('PATCH', `/api/items/${encodeURIComponent(r.item.id)}`, { reset: true });
    });
  };

  return (
    <div className={open ? 'split' : undefined}>
      <div>
        <form className="filters" role="search" aria-label="Filter items" onSubmit={(e) => e.preventDefault()}>
          <label>
            Category
            <select value={category} onChange={(e) => setCategory(e.target.value as Category | '')}>
              <option value="">All</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Disposition
            <select value={disposition} onChange={(e) => setDisposition(e.target.value as Disposition | '')}>
              <option value="">All</option>
              {DISPOSITIONS.map((d) => (
                <option key={d} value={d}>
                  {DISPOSITION_LABELS[d]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Improvement flag
            <select value={flagKind} onChange={(e) => setFlagKind(e.target.value as FlagKind | '')}>
              <option value="">Any</option>
              {FLAG_KINDS.map((k) => (
                <option key={k} value={k}>
                  {FLAG_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Search
            <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, kind or source" />
          </label>
        </form>

        <p role="status">
          Showing {visible.length} of {inv.items.length} items. {selected.size} selected.
        </p>

        <form
          className="toolbar"
          aria-label="Bulk edit"
          onSubmit={(e) => {
            e.preventDefault();
            applyBulk();
          }}
        >
          <label>
            Set selected items to
            <select value={bulk} onChange={(e) => setBulk(e.target.value as Disposition)}>
              {DISPOSITIONS.map((d) => (
                <option key={d} value={d}>
                  {DISPOSITION_LABELS[d]}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={selected.size === 0}>
            Apply to {selected.size} item(s)
          </button>
          <label className="inline">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(visibleIds))}
            />
            Select all shown
          </label>
        </form>

        {CATEGORIES.map((c) => {
          const rows = visible.filter((r) => r.item.category === c);
          if (rows.length === 0) return null;
          return (
            <section key={c} aria-labelledby={`cat-${c}`}>
              <h3 id={`cat-${c}`}>
                {CATEGORY_LABELS[c]} ({rows.length})
              </h3>
              <table>
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="sr-only">Select</span>
                    </th>
                    <th scope="col">Name</th>
                    <th scope="col">Disposition</th>
                    <th scope="col">Rationale</th>
                    <th scope="col">Restore method</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.item.id} aria-selected={r.item.id === openId}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${r.item.name}`}
                          checked={selected.has(r.item.id)}
                          onChange={() => toggle(r.item.id)}
                        />
                      </td>
                      <th scope="row">
                        <button type="button" className="link" onClick={() => setOpenId(r.item.id)}>
                          {r.item.name}
                        </button>
                        {r.flags.length > 0 && <span className="badge">{r.flags.length} flag(s)</span>}
                      </th>
                      <td>
                        {DISPOSITION_LABELS[r.disposition]}
                        {r.override && <span className="badge">overridden</span>}
                      </td>
                      <td>{r.proposal?.rationale}</td>
                      <td>
                        <code>{restoreMethod(r)}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          );
        })}
      </div>

      {open && (
        <aside ref={panelRef} tabIndex={-1} aria-labelledby="detail-h" className="detail">
          <h3 id="detail-h">{open.item.name}</h3>
          <button type="button" onClick={() => setOpenId(undefined)}>
            Close details
          </button>
          <dl>
            <dt>Category</dt>
            <dd>{CATEGORY_LABELS[open.item.category]}</dd>
            <dt>Kind</dt>
            <dd>{open.item.kind}</dd>
            <dt>Source</dt>
            <dd>{open.item.source.join(', ') || 'None'}</dd>
            {open.item.installedVersion && (
              <>
                <dt>Installed version</dt>
                <dd>{open.item.installedVersion}</dd>
              </>
            )}
            {open.item.availableVersion && (
              <>
                <dt>Available version</dt>
                <dd>{open.item.availableVersion}</dd>
              </>
            )}
            <dt>Proposal</dt>
            <dd>
              {open.proposal ? `${DISPOSITION_LABELS[open.proposal.disposition]}. ${open.proposal.rationale}` : 'None'}
            </dd>
          </dl>

          <label>
            Disposition
            <select value={open.disposition} onChange={(e) => setOne(open, e.target.value as Disposition)}>
              {DISPOSITIONS.map((d) => (
                <option key={d} value={d}>
                  {DISPOSITION_LABELS[d]}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => resetOne(open)} disabled={!open.override}>
            Reset to proposal
          </button>

          <h4>Improvement flags</h4>
          {open.flags.length === 0 ? (
            <p>None.</p>
          ) : (
            <>
              <ul>
                {open.flags.map((k) => (
                  <li key={k}>{flagText(open, k)}</li>
                ))}
              </ul>
              <fieldset>
                <legend>Version policy</legend>
                {VERSION_POLICIES.map((p) => (
                  <label key={p} className="inline">
                    <input
                      type="radio"
                      name={`policy-${open.item.id}`}
                      checked={(open.override?.versionPolicy ?? 'latest') === p}
                      onChange={() => setOne(open, open.disposition, p)}
                    />
                    {POLICY_LABELS[p]}
                  </label>
                ))}
              </fieldset>
            </>
          )}

          <h4>Restore step</h4>
          {open.step ? (
            <>
              <p>
                {open.step.requiresAdmin ? 'Needs administrator rights. ' : ''}
                {open.step.dependsOn.length > 0 ? `Runs after: ${open.step.dependsOn.join(', ')}.` : 'No dependencies.'}
              </p>
              <pre tabIndex={0} aria-label="Exact restore command">
                <code>{open.step.command}</code>
              </pre>
            </>
          ) : open.checklist ? (
            <>
              <p>No automated step. Manual checklist entry:</p>
              <p>{open.checklist}</p>
            </>
          ) : (
            <p>No step will act on this item with its current Disposition.</p>
          )}

          <h4>Details</h4>
          <pre tabIndex={0} aria-label="Raw item details">
            <code>{JSON.stringify(open.item.details, null, 2)}</code>
          </pre>
        </aside>
      )}
    </div>
  );
}
