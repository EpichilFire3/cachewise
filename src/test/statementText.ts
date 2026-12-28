import { textOf } from './liveFixtures';
import { popovers, withoutPopovers } from './screens';

// Readers of cost statements in rendered markup. Text is lower case, as textOf gives it, and the space a
// closing tag leaves before a punctuation mark is dropped, so a statement reads the same whatever elements
// its parts sit in.

const tighten = (text: string): string => text.replace(/\s+([,.;:])/g, '$1').trim();

/** What a reader sees before any popover opens. */
export const said = (markup: string): string => tighten(textOf(withoutPopovers(markup)));

/** The text of each popover, in document order. */
export const tips = (markup: string): string[] =>
  popovers(markup).map((text) => tighten(text.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')).toLowerCase());

interface Table {
  headings: string[];
  /** The cells of each row after the headings, left to right. */
  rows: string[][];
}

function cellsOf(row: string): string[] {
  return [...row.matchAll(/<(td|th)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => said(m[2] ?? ''));
}

/** The first table with a heading that matches. */
export function tableHeaded(markup: string, heading: RegExp): Table {
  const tables = [...withoutPopovers(markup).matchAll(/<table\b[\s\S]*?<\/table>/g)].map((table): Table => {
    const [headings = [], ...rows] = [...table[0].matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((row) => cellsOf(row[0]));
    return { headings, rows };
  });
  const found = tables.find((table) => table.headings.some((h) => heading.test(h)));
  if (found === undefined) throw new Error(`no table has a heading matching ${heading}`);
  return found;
}

/** The heading that matches and the one directly before it. */
export function headingPair(table: Table, heading: RegExp): { before: string; heading: string } {
  const at = table.headings.findIndex((h) => heading.test(h));
  return { before: table.headings[at - 1] ?? '', heading: table.headings[at] ?? '' };
}

/** A cell that starts with a dollar estimate, a signed difference or "no price", and holds no token count (spec ui-declutter Behaviour 3 and 5). */
const COST_CELL = /^(?:~?\$\d|<\$0\.01|[+-]\$\d|no price)/;

interface CostCells {
  /** The cell directly before the cost cell. */
  before: string;
  cost: string;
}

/** The cost cell of every row that has one, with the cell directly before it. */
function costCells(table: Table): CostCells[] {
  return table.rows.flatMap((row) => {
    const at = row.findIndex((cell) => COST_CELL.test(cell));
    return at < 0 ? [] : [{ before: row[at - 1] ?? '', cost: row[at] ?? '' }];
  });
}

/** The cost cell whose neighbour on its left holds the token count. */
export function costBeside(table: Table, tokens: string): CostCells {
  const found = costCells(table).find((cells) => cells.before.includes(tokens));
  if (found === undefined) throw new Error(`no row has a cost cell directly after a cell holding ${tokens}`);
  return found;
}

/** The cost cell of the row whose first cell starts with the label. */
export function costOfRow(table: Table, label: string): CostCells {
  const [found] = costCells({ ...table, rows: table.rows.filter((row) => (row[0] ?? '').startsWith(label)) });
  if (found === undefined) throw new Error(`no row labelled ${label} has a cost cell`);
  return found;
}

/** The Sessions list's and the requests table's cost heading, not the "Extra cost" one; "at API prices" is in no heading (spec ui-declutter Behaviour 8). */
export const COST_HEADING = /(?<!extra )\bcost\b/;
export const EXTRA_HEADING = /\bextra cost\b/;

/**
 * Whether a panel's text says "at API prices" as e2-tokens-first Behaviour 7 asks: how often, and whether it says it before its
 * first dollar figure or inside the cost statement that holds it. A printed working's term is text like any other and counts. A
 * model's price line in a working ("<model> at API prices: ...") is the popover line Behaviour 7 allows and does not (spec e4
 * Addendum 2, Failure 52).
 */
export function apiPricesIn(panel: string): { mentions: number; isWithFirstFigure: boolean } {
  const text = panel.replace(/at api prices:/g, 'price line:');
  const phrase = 'at api prices';
  const at = text.indexOf(phrase);
  const figure = text.indexOf('$');
  const open = text.lastIndexOf('(', figure);
  const isInStatement = figure !== -1 && open > text.lastIndexOf(')', figure) && at > open && at < text.indexOf(')', figure);
  return { mentions: text.split(phrase).length - 1, isWithFirstFigure: at !== -1 && (figure === -1 || at < figure || isInStatement) };
}
