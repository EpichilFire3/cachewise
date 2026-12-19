interface CopyByHandProps {
  text: string;
  rows: number;
  cols?: number;
}

/** The text a refused clipboard could not take, in a box that selects itself on focus. */
export function CopyByHand({ text, rows, cols }: CopyByHandProps) {
  return (
    <label>
      <small>copy it by hand</small>
      <textarea readOnly rows={rows} cols={cols} value={text} onFocus={(e) => e.currentTarget.select()} />
    </label>
  );
}
