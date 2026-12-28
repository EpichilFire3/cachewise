import { headings } from './homeRig';
import { textIn } from './screens';
import { said } from './statementText';
import { attrOf } from './theme';

// Readers of the rows of Settings in rendered markup (spec ui-declutter-and-cache-actions Behaviour 65 and 66): a
// control by the text of the label that names it, and the two rows of Connection. The status chip is Setup's too.

const openTagOf = (element: string): string => /^<[^>]*>/.exec(element)?.[0] ?? '';

/** The control the setting's label names: a whole select, or the opening tag of an input or a button. */
export function controlLabelled(markup: string, label: string): string {
  const named = [...markup.matchAll(/<label\b[^>]*>[\s\S]*?<\/label>/g)].map((m) => m[0]).find((text) => textIn(text).startsWith(label));
  if (named === undefined) throw new Error(`no label reads "${label}"`);
  const id = attrOf(openTagOf(named), 'for');
  const controls = [...(id === undefined ? named : markup).matchAll(/<select\b[\s\S]*?<\/select>|<(?:input|button)\b[^>]*>/g)].map((m) => m[0]);
  const control = controls.find((element) => id === undefined || attrOf(openTagOf(element), 'id') === id);
  if (control === undefined) throw new Error(`the label "${label}" names no control`);
  return control;
}

/** Whether the labelled switch is on, and whether it is disabled. */
export function switchLabelled(markup: string, label: string): { on: boolean; disabled: boolean } {
  const tag = openTagOf(controlLabelled(markup, label));
  return { on: attrOf(tag, 'checked') !== undefined || attrOf(tag, 'aria-checked') === 'true', disabled: attrOf(tag, 'disabled') !== undefined };
}

/** The options of the labelled select in order, and those selected. */
export function selectLabelled(markup: string, label: string): { options: string[]; selected: string[] } {
  const options = [...controlLabelled(markup, label).matchAll(/<option\b[^>]*>[\s\S]*?<\/option>/g)].map((m) => ({ text: textIn(m[0]), selected: attrOf(openTagOf(m[0]), 'selected') !== undefined }));
  return { options: options.map(({ text }) => text), selected: options.filter(({ selected }) => selected).map(({ text }) => text) };
}

/** What the first status chip in the markup reads, lower case. */
export const chipIn = (markup: string): string => /not connected|connected \d\d:\d\d|sample data/.exec(said(markup))?.[0] ?? 'no status';

interface ConnectionRow {
  chip: string;
  /** Where the row's "Set up" link goes. */
  setUp: string | undefined;
}

function rowIn(row: string): ConnectionRow {
  const link = [...row.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].find((m) => said(m[1] ?? '').startsWith('set up'));
  return { chip: chipIn(row), setUp: link === undefined ? undefined : attrOf(openTagOf(link[0]), 'href') };
}

/** The rows "Status line" and "Hook" of the Connection section. */
export function connectionRows(markup: string): { statusLine: ConnectionRow; hook: ConnectionRow } {
  const all = headings(markup);
  const at = all.findIndex((h) => h.text === 'connection');
  const heading = all[at];
  if (heading === undefined) throw new Error('Settings has no section headed "Connection"');
  const section = markup.slice(heading.to, all[at + 1]?.from ?? markup.length);
  const statusLine = section.search(/>\s*Status line\s*</);
  const hook = section.search(/>\s*Hook\s*</);
  if (statusLine < 0 || hook < statusLine) throw new Error('Connection does not show the rows "Status line" and "Hook" in order');
  return { statusLine: rowIn(section.slice(statusLine + 1, hook)), hook: rowIn(section.slice(hook + 1)) };
}
