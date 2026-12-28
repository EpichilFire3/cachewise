import type { ReactNode } from 'react';

interface SettingRowProps {
  label: string;
  /** The id of the row's control, which the label then names; a row of text or links has none. */
  htmlFor?: string;
  help?: ReactNode;
  children: ReactNode;
}

/** One setting: its label on the left, its control on the right and at most one help line under the control. */
export function SettingRow({ label, htmlFor, help, children }: SettingRowProps) {
  return (
    <div className="setting">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
      <div className="setting-control">{children}</div>
      {help && <small>{help}</small>}
    </div>
  );
}
