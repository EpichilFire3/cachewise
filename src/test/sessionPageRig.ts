import { createElement } from 'react';
import type { SessionView } from '../core/sessions';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { settle } from './detailsRig';
import { type ModePage, namesOf, openMode } from './displayModeRig';
import { clickOn, elementsIn, type FakeElement } from './fakePage';
import { detailPath, getJson, HOUR, loadFixture, onlyId, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { said, tableHeaded } from './statementText';
import { sessionsResponse } from './themeScreens';

// Readers of a session's page as spec ui-declutter-and-cache-actions Behaviour 51 to 53 lay it out: the labelled
// values of its header and lead, drawn before the strip, and its Requests table, the one with the column "Why
// re-read". Text is lower case (statementText.ts). A page that is pressed is mounted on the fake page of
// displayModeRig.ts in Regular; the caller restores storage, the globals, the timers and the folders.

const PAGE_NOW = T0 + HOUR;

const WHY = /\bwhy re-read\b/;

/** The toggle, the chip for all requests and a re-read's copy button, by the names Behaviour 52 and 53 give them. */
export const TECHNICAL = /^show technical columns/;
export const ALL = /^all\b(?! sessions)/;
export const COPY = /copy these requests as markdown/;

/** A session's page over a view built without a server; the view's id is the builders' default, sess-1. */
export function viewMarkup(view: SessionView): string {
  const detail: SessionDetailResponse = { ...view, notifies: [] };
  return renderSeeded(
    [
      [['sessions'], sessionsResponse()],
      [['sessions', view.id], detail],
    ],
    createElement(SessionDetail, { id: view.id }),
    PAGE_NOW,
  );
}

/** The page of the files' only session, mounted, read and unmounted. */
export async function onSessionPage<T>(files: Files, read: (page: ModePage) => T | Promise<T>): Promise<T> {
  const loaded = await loadFixture(files);
  const id = onlyId(loaded);
  const sessions = await getJson<SessionsResponse>(loaded.app, '/api/sessions');
  const detail = await getJson<SessionDetailResponse>(loaded.app, detailPath(id));
  const page = await openMode({ kind: 'working', mode: 'regular' }, async () => createElement((await import('../ui/screens/SessionDetail')).SessionDetail, { id }), PAGE_NOW, [
    [['sessions'], sessions],
    [['sessions', id], detail],
  ]);
  try {
    return await read(page);
  } finally {
    await page.unmount();
  }
}

/** The controls under the root with a name that matches, in document order: buttons, inputs and elements with a control's role. */
export function controlsNamed(root: FakeElement, name: RegExp): FakeElement[] {
  const elements = elementsIn(root);
  const isControl = (e: FakeElement): boolean => ['BUTTON', 'INPUT'].includes(e.nodeName) || ['switch', 'checkbox', 'radio', 'tab'].includes(e.getAttribute('role') ?? '');
  return elements.filter((e) => isControl(e) && namesOf(e, elements).some((given) => name.test(given)));
}

/** Clicks the first control with a name that matches, and lets React draw. */
export async function pressNamed(root: FakeElement, name: RegExp): Promise<void> {
  const [control] = controlsNamed(root, name);
  if (control === undefined) throw new Error(`no control has a name matching ${name}`);
  // A browser flips a checkbox or a radio before it sends the click.
  if (control.nodeName === 'INPUT') control.checked = !control.checked;
  clickOn(control);
  await settle();
}

/** The page's markup from the Requests table on. */
export function fromRequests(markup: string): string {
  const table = [...markup.matchAll(/<table\b[\s\S]*?<\/table>/g)].find((m) => WHY.test(textOf(m[0])));
  if (table === undefined) throw new Error('the page has no Requests table');
  return markup.slice(table.index);
}

/** How many tables on the page have the column "Why re-read". */
export const requestsTables = (markup: string): number => [...markup.matchAll(/<table\b[\s\S]*?<\/table>/g)].filter((m) => WHY.test(textOf(m[0]))).length;

/** The cells of each row of the Requests table, left to right. */
export const requestRows = (markup: string): string[][] => tableHeaded(markup, WHY).rows;

function columnAt(markup: string, heading: string): number {
  const at = tableHeaded(markup, WHY).headings.findIndex((h) => h.startsWith(heading));
  if (at < 0) throw new Error(`the Requests table has no column ${heading}`);
  return at;
}

/** The Requests table's cells under the heading, top to bottom. */
export function requestColumn(markup: string, heading: string): string[] {
  const at = columnAt(markup, heading);
  return requestRows(markup).map((row) => row[at] ?? '');
}

/** What the rows of the Requests table say outside the State column, which has a state of its own. */
export function besideState(markup: string): string {
  const state = columnAt(markup, 'state');
  return requestRows(markup)
    .map((row) => row.filter((_, at) => at !== state).join(' '))
    .join(' ');
}

/** What the page says before its strip, whose marks are the elements with data-tip: the breadcrumb, the header and the lead. */
export function topText(markup: string): string {
  const mark = markup.search(/\sdata-tip="/);
  return said(mark < 0 ? markup : markup.slice(0, markup.lastIndexOf('<', mark)));
}

/** A value directly beside its label, on either side; "cost" is not "extra cost", nor "tokens" "tokens re-read". */
function beside(label: string, value: string): RegExp {
  const literal = value.replace(/[$.]/g, '\\$&');
  return new RegExp(`(?<!extra )\\b${label}:? ${literal}(?!\\w|[.,]\\d)|(?<![\\w.,~$-])${literal} ${label}\\b(?! re-read)`);
}

/** The labelled values, label to value, that the top of the page does not show. */
export function unlabelled(markup: string, values: Record<string, string>): string[] {
  const text = topText(markup);
  return Object.entries(values)
    .filter(([label, value]) => !beside(label, value).test(text))
    .map(([label, value]) => `${label} ${value}`);
}
