import { createElement, type ReactElement } from 'react';
import { vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import type { Mark, MarkChange, MarksRequest } from '../core/marks';
import type { SessionSummary, SessionsResponse } from '../server/app';
import { COLD, NOW, responseOf } from './continueFixtures';
import { openContinue, type ContinuePage } from './continueRig';
import { norm } from './detailsRig';
import { openMode } from './displayModeRig';
import { elementsIn, FakeElement, type FakeDocument, type FakeNode } from './fakePage';
import { HOUR } from './jsonl';

// Continue and All sessions over a server that keeps marks, worked as a person does (ticket #76). The server is a
// fake at the HTTP boundary: it answers the two lists and PUT /api/marks in the shapes of the contract, and the
// real route is tested in marksApi.test.ts. The caller closes its pages, then calls restoreStorage, unstubs the
// globals and restores real timers in its own afterEach.

/** Why a save fails when the server cannot be reached. */
export const REASON = 'reason qx7';

/** How the server takes a change: keeps it, cannot be reached, answers with an error, or keeps it only once released. */
type Taking = 'saves' | 'unreachable' | 'error' | 'holds';

function pathOf(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.pathname;
  return '';
}

/** The entry after the change; a mark that is taken off leaves no field. */
function changed(mark: Mark, change: MarkChange): Mark {
  const next = new Map<string, unknown>(Object.entries(mark));
  if ('name' in change) next.set('name', (change.name ?? '').trim());
  if ('pinned' in change) next.set('pinned', change.pinned);
  if ('dropped' in change) next.set('droppedAt', change.dropped ? NOW : false);
  return Object.fromEntries([...next].filter(([, value]) => value !== '' && value !== false)) as Mark;
}

export class MarksServer<S extends { id: string; marks?: Mark }> {
  /** Every change asked for, in order. */
  readonly changes: MarksRequest[] = [];
  /** How many times a list was asked for. */
  asked = 0;
  taking: Taking = 'saves';
  readonly #marks = new Map<string, Mark>();
  readonly #held: (() => void)[] = [];
  readonly #sessions: S[];
  readonly #bodyOf: (sessions: S[]) => object;
  constructor(sessions: S[], bodyOf: (sessions: S[]) => object) {
    this.#sessions = sessions;
    this.#bodyOf = bodyOf;
    for (const { id, marks } of sessions) if (marks !== undefined) this.#marks.set(id, marks);
  }
  /** What is kept for the session; an empty mark when nothing is. */
  kept(id: string): Mark {
    return this.#marks.get(id) ?? {};
  }
  /** Lets the changes held so far be saved. */
  release(): void {
    for (const save of this.#held.splice(0)) save();
  }
  readonly fetch = (input: unknown, init?: RequestInit): Promise<Response> => {
    const path = pathOf(input);
    if (path === '/api/marks' && init?.method === 'PUT') return this.#take(JSON.parse(String(init.body)) as MarksRequest);
    if (path !== '/api/continue' && path !== '/api/sessions') return Promise.reject(new Error(`unhandled request: ${path}`));
    this.asked += 1;
    return Promise.resolve(Response.json(this.#bodyOf(this.#sessions.map((s) => ({ ...s, marks: this.#marks.get(s.id) })))));
  };
  #take(request: MarksRequest): Promise<Response> {
    this.changes.push(request);
    if (this.taking === 'unreachable') return Promise.reject(new Error(REASON));
    if (this.taking === 'error') return Promise.resolve(new Response('Internal Server Error', { status: 500 }));
    if (this.taking === 'saves') return Promise.resolve(this.#save(request));
    return new Promise((resolve) => {
      this.#held.push(() => resolve(this.#save(request)));
    });
  }
  #save({ ids, change }: MarksRequest): Response {
    for (const id of ids) {
      const next = changed(this.kept(id), change);
      if (Object.keys(next).length === 0) this.#marks.delete(id);
      else this.#marks.set(id, next);
    }
    return Response.json({ marks: Object.fromEntries(ids.map((id) => [id, this.kept(id)])) });
  }
}

/** The cold session of continueFixtures.ts under another id and title, left so long before NOW. */
export function left(title: string, ms: number, more: Partial<ContinueSession> = {}): ContinueSession {
  const lastTs = NOW - ms;
  return { ...COLD, id: `s-${title.toLowerCase().replace(/\s+/g, '-')}`, title, startTs: lastTs - HOUR, lastTs, expiresAt: lastTs + HOUR, ...more };
}

export interface MarkedPage extends ContinuePage {
  server: MarksServer<ContinueSession>;
}

/** Continue over these sessions, the marks they carry kept by the server. */
export async function openMarked(sessions: ContinueSession[]): Promise<MarkedPage> {
  const server = new MarksServer(sessions, responseOf);
  const page = await openContinue(sessions);
  vi.stubGlobal('fetch', server.fetch);
  return { ...page, server };
}

export interface TablePage {
  root: FakeElement;
  markup: () => string;
  server: MarksServer<SessionSummary>;
  pass: (ms: number) => Promise<void>;
  close: () => Promise<void>;
}

/** All sessions over the response, the marks its rows carry kept by the server. */
export async function openTable(response: SessionsResponse, now: number): Promise<TablePage> {
  const server = new MarksServer(response.sessions, (sessions) => ({ ...response, sessions }));
  const cache: { clear: () => void } = { clear: () => undefined };
  const build = async (): Promise<ReactElement> => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now });
    vi.stubGlobal('fetch', server.fetch);
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { Sessions } = await import('../ui/screens/Sessions');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    cache.clear = () => client.clear();
    return createElement(QueryClientProvider, { client }, createElement(Sessions));
  };
  const page = await openMode({ kind: 'working' }, build, now);
  const pass = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms);
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(10);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  await pass(0);
  return {
    root: page.root,
    markup: page.markup,
    server,
    pass,
    close: async () => {
      // The screen's own client is cleared first, so the unmount waits out what that leaves behind.
      cache.clear();
      await page.unmount();
    },
  };
}

// What is on the page.

/** What a button says: its text, or its aria-label when it has none. */
export const labelOf = (button: FakeElement): string => norm(button.textContent) || norm(button.getAttribute('aria-label') ?? '');

/** The buttons under the element whose label matches, in document order. */
export const buttonsNamed = (root: FakeElement, label: RegExp): FakeElement[] => elementsIn(root).filter((e) => e.nodeName === 'BUTTON' && label.test(labelOf(e)));

export function buttonNamed(root: FakeElement, label: RegExp): FakeElement {
  const [button] = buttonsNamed(root, label);
  if (button === undefined) throw new Error(`no button is named ${String(label)}`);
  return button;
}

/** A card has the copy button of Reopen's Terminal form or, once archived, Restore (spec L1 Behaviour 42, 48); an undo line has neither. */
const isCard = (e: FakeElement): boolean => (e.getAttribute('class') ?? '').split(/\s+/).includes('continue-card') && buttonsNamed(e, /^(?:copy|restore)\b/).length > 0;

/** The card's name: the text of its link to the session's page. */
function nameOn(card: FakeElement): string {
  const link = elementsIn(card).find((e) => e.nodeName === 'A' && (e.getAttribute('href') ?? '').startsWith('#/sessions/'));
  if (link === undefined) throw new Error('a card has no link to its session');
  return norm(link.textContent);
}

export function cardNamed(root: FakeElement, name: string): FakeElement {
  const card = elementsIn(root).find((e) => isCard(e) && nameOn(e) === name);
  if (card === undefined) throw new Error(`no card is named ${name}`);
  return card;
}

/** The elements around the node, innermost first. */
function around(node: FakeNode): FakeElement[] {
  const parent = node.parentNode;
  if (parent === null) return [];
  return [...(parent instanceof FakeElement ? [parent] : []), ...around(parent)];
}

/** The text of the smallest element around the button that holds a match, or '' when none does. */
export function besideButton(button: FakeElement, what: RegExp): string {
  return (
    around(button)
      .map((e) => norm(e.textContent))
      .find((text) => what.test(text)) ?? ''
  );
}

/** What stands on Continue from top to bottom, lower case: the name of each card, and "archived." for each line "Archived. Undo" (spec L1 Behaviour 48). */
export function outline(root: FakeElement): string[] {
  return elementsIn(root).flatMap((e) => {
    if (isCard(e)) return [nameOn(e)];
    if (e.nodeName !== 'BUTTON' || !/^undo\b/.test(labelOf(e))) return [];
    return [besideButton(e, /\barchived\./) === '' ? 'an undo button with no line' : 'archived.'];
  });
}

/** The filter chips of Pick up (spec L1 Behaviour 46), by their words in lower case. */
export type ChipWord = 'warm' | 'cold' | 'idle' | 'archived';

const chipNamed = (root: FakeElement, word: ChipWord): FakeElement => buttonNamed(root, new RegExp(`^${word}\\s*\\d+\\b`));

/** The number each chip carries. */
export function chipCounts(root: FakeElement): Record<ChipWord, number> {
  const count = (word: ChipWord): number => Number(/\d+/.exec(labelOf(chipNamed(root, word)))?.[0]);
  return { warm: count('warm'), cold: count('cold'), idle: count('idle'), archived: count('archived') };
}

function pageOf(root: FakeElement): FakeDocument {
  if (root.ownerDocument === null) throw new Error('the screen is on no page');
  return root.ownerDocument;
}

export const focused = (root: FakeElement): FakeNode => pageOf(root).activeElement;

/** The button that has the focus, the card it is on (null: on none), and whether that button was brought into view. */
function focusOn(root: FakeElement): { button: string; card: string | null; inSight: boolean } {
  const at = focused(root);
  const card = around(at).find(isCard);
  const view = pageOf(root).inView;
  return {
    button: at instanceof FakeElement && at.nodeName === 'BUTTON' ? labelOf(at) : at.nodeName,
    card: card === undefined ? null : nameOn(card),
    inSight: view !== null && (view.contains(at) || at.contains(view)) && elementsIn(root).includes(view),
  };
}

/**
 * The focus on the button that opens a menu: what the menu offers, the card the button is on and whether it was brought
 * into view. The secondary actions sit in that menu (spec L1 Behaviour 13), so the focus of a closed menu is on its button.
 * `offers` is empty when the focus is on anything else.
 */
export function focusOnMenu(root: FakeElement): { offers: string[]; card: string | null; inSight: boolean } {
  const at = focused(root);
  const id = at instanceof FakeElement && at.nodeName === 'BUTTON' ? at.getAttribute('popovertarget') : null;
  const menu = id === null ? undefined : elementsIn(root).find((e) => e.getAttribute('id') === id && e.hasAttribute('popover'));
  const { card, inSight } = focusOn(root);
  return { offers: menu === undefined ? [] : buttonsNamed(menu, /./).map(labelOf), card, inSight };
}

// What a person does. A browser's defaults the fake page lacks: a click on a form's submit button and Enter in a
// field submit the form, and a field takes no more than its maxlength.

type Passing = Pick<ContinuePage, 'root' | 'pass'>;

function submitFrom(element: FakeElement): void {
  around(element)
    .find((e) => e.nodeName === 'FORM')
    ?.fire('submit');
}

export async function pressButton(page: Passing, button: FakeElement): Promise<void> {
  button.focus();
  const click = button.fire('click');
  if (!click.defaultPrevented && !button.hasAttribute('disabled') && (button.getAttribute('type') ?? 'submit') === 'submit') submitFrom(button);
  await page.pass(50);
  await page.pass(50);
}

/** Presses the first button under the element whose label matches. */
export const pressNamed = (page: Passing, within: FakeElement, label: RegExp): Promise<void> => pressButton(page, buttonNamed(within, label));

/** Turns the chip on or off. */
export const toggleChip = (page: Passing, word: ChipWord): Promise<void> => pressButton(page, chipNamed(page.root, word));

/** A text field, which a radio button or a checkbox of the toolbar is not. */
const isField = (e: FakeElement): boolean => e.nodeName === 'INPUT' && !/^(?:radio|checkbox)$/.test(e.type || (e.getAttribute('type') ?? ''));

export function fieldIn(root: FakeElement): FakeElement {
  const field = elementsIn(root).find(isField);
  if (field === undefined) throw new Error('no text field is open');
  return field;
}

/** Whether a text field is open. */
export const hasField = (root: FakeElement): boolean => elementsIn(root).some(isField);

/** React writes a field's first text as its default value. */
export const textOfField = (field: FakeElement): string => field.value || field.defaultValue;

/** Types over all of the field's text. */
export async function typeOver(page: Passing, text: string): Promise<void> {
  const field = fieldIn(page.root);
  // An input with no type is a text field in a browser.
  if (field.type === '') field.type = 'text';
  const limit = field.getAttribute('maxlength');
  field.focus();
  field.edit(() => (limit === null ? text : text.slice(0, Number(limit))));
  await page.pass(50);
}

/** A key pressed in the open field. */
export async function pressInField(page: Passing, key: 'Enter' | 'Escape'): Promise<void> {
  const field = fieldIn(page.root);
  field.focus();
  const down = field.fire('keydown', key);
  if (key === 'Enter' && !down.defaultPrevented) submitFrom(field);
  field.fire('keyup', key);
  await page.pass(50);
  await page.pass(50);
}
