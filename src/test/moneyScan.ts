import { hoverWorking, triggersIn } from './chartTipsRig';
import { elementsIn, FakeElement, type FakeNode } from './fakePage';

// Reads a mounted page as the pieces of spec e2-tokens-first Behaviour 24: each sentence, table cell, popover,
// printed working and chart tip, and each text of a drawing, so a dollar figure can be looked for piece by
// piece. A cell's and a sentence's text leaves out the workings that belong to its figures, which are pieces
// of their own.

export interface Piece {
  kind: 'sentence' | 'cell' | 'popover' | 'working' | 'drawing' | 'tip';
  text: string;
}

/** Elements that run on inside a line of text; any other element starts a line of its own. */
const INLINE = new Set(
  ['A', 'ABBR', 'B', 'BUTTON', 'CITE', 'DL', 'DT', 'EM', 'I', 'KBD', 'LABEL', 'MARK', 'OUTPUT', 'Q', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR'],
);

/** Code is not prose: a shell snippet's $1 is no dollar figure. */
const CODE = new Set(['CODE', 'PRE', 'SCRIPT', 'STYLE', 'TEXTAREA']);

const CELL = new Set(['TD', 'TH']);

const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();

function textNodes(node: FakeNode): FakeNode[] {
  return node.nodeType === 3 ? [node] : node.childNodes.flatMap(textNodes);
}

const wholeText = (node: FakeNode): string => tidy(textNodes(node).map((text) => text.nodeValue ?? '').join(' '));

/** A stretch of text; a term is the figure a printed working repeats above its lines. */
interface Run {
  text: string;
  isTerm: boolean;
}

const BREAK = 'break';

/** The text under a node as runs, with a break around every block; popovers, workings, drawings and code are left out, a cell is a break. */
function runsOf(node: FakeNode, isTerm = false): (Run | typeof BREAK)[] {
  if (node.nodeType === 3) return [{ text: node.nodeValue ?? '', isTerm }];
  if (!(node instanceof FakeElement)) return [];
  if (CELL.has(node.nodeName)) return [BREAK];
  if (node.hasAttribute('popover') || node.nodeName === 'DD' || node.nodeName === 'svg' || CODE.has(node.nodeName)) return [];
  const inside = node.childNodes.flatMap((child) => runsOf(child, isTerm || node.nodeName === 'DT'));
  return INLINE.has(node.nodeName) ? inside : [BREAK, ...inside, BREAK];
}

/** The runs as text; nothing when only terms are left, which are read with their workings. */
function lineOf(runs: Run[]): string {
  const said = runs.filter((run) => run.text.trim() !== '');
  return said.every((run) => run.isTerm) ? '' : tidy(said.map((run) => run.text).join(' '));
}

function sentencesIn(root: FakeElement): string[] {
  const lines: Run[][] = [[]];
  for (const run of runsOf(root)) {
    if (run === BREAK) lines.push([]);
    else lines.at(-1)?.push(run);
  }
  return lines.flatMap((line) => lineOf(line).split(/(?<=[.!?])\s+(?=[A-Z])/));
}

const cellText = (cell: FakeElement): string => lineOf(cell.childNodes.flatMap((child) => runsOf(child)).filter((run): run is Run => run !== BREAK));

/** Each figure's printed working: its lines alone, as its popover holds them, and under their figure. */
function workingsOf(list: FakeElement): string[] {
  const groups: { term: string; lines: string[] }[] = [];
  for (const element of elementsIn(list)) {
    if (element.nodeName === 'DT') groups.push({ term: wholeText(element), lines: [] });
    if (element.nodeName === 'DD') groups.at(-1)?.lines.push(wholeText(element));
  }
  return groups.flatMap(({ term, lines }) => [lines.join(' '), [term, ...lines].join(' ')]);
}

function inPopover(element: FakeElement): boolean {
  for (let node: FakeNode | null = element.parentNode; node !== null; node = node.parentNode) {
    if (node instanceof FakeElement && node.hasAttribute('popover')) return true;
  }
  return false;
}

const DRAWN = new Set(['text', 'title', 'desc']);

/** Every piece of the page as it stands, chart tips apart. */
export function piecesOn(root: FakeElement): Piece[] {
  const page = root.ownerDocument?.body ?? root;
  const elements = elementsIn(page).filter((element) => !inPopover(element));
  const pieces: Piece[] = [
    ...sentencesIn(page).map((text): Piece => ({ kind: 'sentence', text })),
    ...elements.filter((e) => CELL.has(e.nodeName)).map((e): Piece => ({ kind: 'cell', text: cellText(e) })),
    ...elements.filter((e) => e.hasAttribute('popover')).map((e): Piece => ({ kind: 'popover', text: wholeText(e) })),
    ...elements.filter((e) => e.nodeName === 'DL').flatMap(workingsOf).map((text): Piece => ({ kind: 'working', text })),
    ...elements.filter((e) => DRAWN.has(e.nodeName)).map((e): Piece => ({ kind: 'drawing', text: wholeText(e) })),
  ];
  return pieces.filter((piece) => piece.text !== '');
}

/** The tip each drawn element of the page's charts opens on hover. */
export async function tipsOn(root: FakeElement): Promise<Piece[]> {
  const tips: Piece[] = [];
  for (const trigger of triggersIn(root).filter(({ element }) => element.hasAttribute('data-tip'))) {
    const text = await hoverWorking(trigger);
    if (text !== null) tips.push({ kind: 'tip', text: tidy(text) });
  }
  return tips;
}

export const holdsDollars = ({ text }: Piece): boolean => /\$\d/.test(text);

/** A count and the word tokens, up to two words between ("1,000 cached input tokens"), or the word and then a count; never the digits of a dollar figure. */
const TOKEN_FIGURE = /(?<![$\d.,])\d[\d.,]*[km]?\s+(?:[a-z-]+\s+){0,2}tokens?|tokens?:?\s+\d/i;

/** Behaviour 24's two exceptions: an axis tick, a dollar figure alone in a drawing, and the sentence of item 27. */
const isException = ({ kind, text }: Piece): boolean =>
  (kind === 'drawing' && /^[-+]?\$[\d.,]+[kM]?$/.test(text)) || /token count not in the log/i.test(text);

/** Whether the piece holds a dollar figure and no token figure, outside the two exceptions. */
export const isBare = (piece: Piece): boolean => holdsDollars(piece) && !TOKEN_FIGURE.test(piece.text) && !isException(piece);

/** Whether the piece holds a dollar range whose two ends read the same; "<$0.01" and "$0.01" do not. */
export const hasEqualEnds = ({ text }: Piece): boolean => [...text.matchAll(/(<?\$\d[\d,]*(?:\.\d+)?)\s+to\s+(<?\$\d[\d,]*(?:\.\d+)?)/g)].some((range) => range[1] === range[2]);
