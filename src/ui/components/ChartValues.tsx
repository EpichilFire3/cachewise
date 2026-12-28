import { useDisplayMode } from '../lib/displayMode';

interface ChartValuesProps {
  /** The chart's title: names the table. */
  title: string;
  columns: string[];
  /** One row per bar, point or marker, with a cell under each column. */
  rows: { key: string; cells: string[] }[];
}

/** What a chart's elements hold, as a table under it, printed in Accessible; in Regular each element opens the same working in a popover (ChartTips). */
export function ChartValues({ title, columns, rows }: ChartValuesProps) {
  if (useDisplayMode() !== 'accessible') return null;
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
                <td key={c} data-label={c}>{r.cells[i]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
