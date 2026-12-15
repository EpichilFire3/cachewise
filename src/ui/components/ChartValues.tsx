import { Details, DetailsButton, useDetailsOpen } from './Details';

interface ChartValuesProps {
  /** The chart's title: names the control and the table. */
  title: string;
  columns: string[];
  /** One row per bar, point or marker; its last cell is the hover text. */
  rows: { key: string; cells: string[] }[];
}

function ValuesTable({ title, columns, rows }: ChartValuesProps) {
  if (!useDetailsOpen()) return null;
  return (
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
            {r.cells.map((cell, i) => (
              <td key={columns[i]}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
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
