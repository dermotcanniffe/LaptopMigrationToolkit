import { CATEGORIES, DISPOSITIONS } from '../../core/types.js';
import { CATEGORY_LABELS, DISPOSITION_LABELS, type Inventory } from '../api.js';

export function OverviewView({ inv }: { inv: Inventory }): JSX.Element {
  return (
    <div className="grid-2">
      <section aria-labelledby="by-disp">
        <h3 id="by-disp">Items per Disposition</h3>
        <table>
          <caption className="sr-only">Items per Disposition</caption>
          <thead>
            <tr>
              <th scope="col">Disposition</th>
              <th scope="col">Items</th>
            </tr>
          </thead>
          <tbody>
            {DISPOSITIONS.map((d) => (
              <tr key={d}>
                <th scope="row">{DISPOSITION_LABELS[d]}</th>
                <td>{inv.counts.byDisposition[d]}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td>{inv.items.length}</td>
            </tr>
          </tfoot>
        </table>
      </section>
      <section aria-labelledby="by-cat">
        <h3 id="by-cat">Items per Category</h3>
        <table>
          <caption className="sr-only">Items per Category</caption>
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col">Items</th>
            </tr>
          </thead>
          <tbody>
            {CATEGORIES.map((c) => (
              <tr key={c}>
                <th scope="row">{CATEGORY_LABELS[c]}</th>
                <td>{inv.counts.byCategory[c]}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td>{inv.items.length}</td>
            </tr>
          </tfoot>
        </table>
      </section>
    </div>
  );
}
