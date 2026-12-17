import { Details, DetailsButton, useDetailsOpen } from './Details';

interface ChartValuesProps {
  /** The chart's title: names the control and the table. */
  title: string;
  columns: string[];
  /** One row per bar, point or marker, with a cell under each column. */
  rows: { key: string; cells: string[] }[];
}

function ValuesTable({ title, columns, rows }: ChartValuesProps) {
  if (!useDetailsOpen()) return null;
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

/** What a chart's hovers show, as a table under it that a keyboard and a screen reader reach once its Show details is pressed. */
export function ChartValues(props: ChartValuesProps) {
  return (
    <Details>
      <DetailsButton of={props.title} />
      <ValuesTable {...props} />
    </Details>
  );
}
