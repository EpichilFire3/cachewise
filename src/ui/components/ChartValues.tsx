import { useDisplayMode } from '../lib/displayMode';

interface ChartValuesProps {
  /** The chart's title: names the table. */
  title: string;
  columns: string[];
  /** One row per bar, point or marker, with a cell under each column. */
  rows: { key: string; cells: string[] }[];
}

function ValuesTable({ title, columns, rows }: ChartValuesProps) {
  return (
    <div className="scroll">
      <table className="chart-values">
        <caption>Values of the chart: {title}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              {columns.map((c, i) => (
                <td key={c}>{r.cells[i]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What a chart's hovers show, as a table under it: always printed in Accessible, and in Regular folded under a native disclosure, which a keyboard and a screen reader reach. */
export function ChartValues(props: ChartValuesProps) {
  if (useDisplayMode() === 'accessible') return <ValuesTable {...props} />;
  return (
    <details>
      <summary>Chart values</summary>
      <ValuesTable {...props} />
    </details>
  );
}
