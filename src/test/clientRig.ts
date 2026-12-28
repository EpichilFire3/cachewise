import { createElement, type ReactElement } from 'react';
import type { ContinueResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import { NOW } from './continueFixtures';
import { norm, settle } from './detailsRig';
import { type ModePage, openMode } from './displayModeRig';
import { clickOn, elementsIn, type FakeElement } from './fakePage';
import { liveResponse } from './shellFixtures';

// The Continue screen with its tabs, opened as a visit to the page, and the client choice at its top (spec L1 Behaviour
// 43: a three-way segmented control labelled "Where do you use Claude?"). The spec fixes the words of the control and
// not its markup, so a choice is read by its accessible name and by the state it gives assistive technology: a radio
// input, or a button or an element of role radio with aria-checked or aria-pressed. The caller unmounts its pages, then
// calls restoreStorage, unstubs the globals and restores real timers in its own afterEach.

/** What browser storage holds, key by key. */
export type Kept = [string, string][];

export function stored(): Kept {
  const { localStorage } = globalThis;
  return Array.from({ length: localStorage.length }, (_, k) => localStorage.key(k) ?? '').map((key) => [key, localStorage.getItem(key) ?? '']);
}

export interface VisitOptions {
  /** What an earlier visit left in browser storage. */
  kept?: Kept;
  now?: number;
  live?: LiveResponse;
}

/** A new visit to the Pick up tab: the application modules are loaded afresh over the storage. */
export function visit(response: ContinueResponse, { kept = [], now = NOW, live = { ...liveResponse([]), now } }: VisitOptions = {}): Promise<ModePage> {
  const build = async (): Promise<ReactElement> => {
    for (const [key, value] of kept) globalThis.localStorage.setItem(key, value);
    const { ContinueScreen } = await import('../ui/screens/ContinueScreen');
    return createElement(ContinueScreen, { tab: 'continue' });
  };
  return openMode({ kind: 'working' }, build, now, [
    [['continue'], response],
    [['live'], live],
  ]);
}

export type ClientLabel = 'Terminal' | 'VS Code' | 'Claude app';

const LABELS = ['terminal', 'vs code', 'claude app'];

const isRadio = (e: FakeElement): boolean => e.nodeName === 'INPUT' && (e.type || e.getAttribute('type')) === 'radio';

function textOfIds(all: FakeElement[], ids: string | null): string {
  return (ids ?? '')
    .split(/\s+/)
    .map((id) => all.find((e) => e.getAttribute('id') === id)?.textContent ?? '')
    .join(' ');
}

/** The names the element can have: its own text, aria-label, aria-labelledby, and the label around it or for it. */
function namesOf(element: FakeElement, all: FakeElement[]): string[] {
  const id = element.getAttribute('id');
  const labels = all.filter((e) => e.nodeName === 'LABEL' && (e.contains(element) || (id !== null && e.getAttribute('for') === id)));
  return [element.textContent, element.getAttribute('aria-label') ?? '', textOfIds(all, element.getAttribute('aria-labelledby')), ...labels.map((e) => e.textContent)].map(norm);
}

interface Choice {
  label: string;
  element: FakeElement;
}

function choicesIn(root: FakeElement): Choice[] {
  const all = elementsIn(root);
  return all
    .filter((e) => isRadio(e) || e.nodeName === 'BUTTON' || e.getAttribute('role') === 'radio')
    .flatMap((element) => {
      const label = namesOf(element, all).find((name) => LABELS.includes(name));
      return label === undefined ? [] : [{ label, element }];
    });
}

/** The choices the control offers, in lower case. */
export const clientsOffered = (root: FakeElement): string[] => choicesIn(root).map(({ label }) => label);

/** Whether a toggle or a choice is on, by the state it gives assistive technology. */
export const isOn = (e: FakeElement): boolean => (isRadio(e) ? e.checked : ['aria-checked', 'aria-pressed', 'aria-selected'].some((name) => String(e.getAttribute(name)) === 'true'));

/** The choices that are selected, in lower case. */
export const clientsSelected = (root: FakeElement): string[] =>
  choicesIn(root)
    .filter(({ element }) => isOn(element))
    .map(({ label }) => label);

/** The names of the elements that hold every choice: aria-label, aria-labelledby or a fieldset's legend. */
export function questionsAsked(root: FakeElement): string[] {
  const all = elementsIn(root);
  const choices = choicesIn(root);
  return all
    .filter((e) => choices.length > 0 && choices.every(({ element }) => e.contains(element)))
    .flatMap((e) => {
      const legends = e.nodeName === 'FIELDSET' ? elementsIn(e).filter((x) => x.nodeName === 'LEGEND') : [];
      return [e.getAttribute('aria-label') ?? '', textOfIds(all, e.getAttribute('aria-labelledby')), ...legends.map((x) => x.textContent)];
    })
    .map(norm)
    .filter((name) => name !== '');
}

/** After a radio input changes, React asks the document for the inputs of its group, a selector the fake page lacks. */
function answerRadioGroups(root: FakeElement): void {
  const page = root.ownerDocument;
  if (page === null) throw new Error('the screen is on no page');
  const querySelectorAll = (selector: string): FakeElement[] => {
    const name = /name="([^"]*)"/.exec(selector)?.[1];
    return elementsIn(page).filter((e) => isRadio(e) && (e.name || e.getAttribute('name')) === name);
  };
  Object.assign(page, { querySelectorAll });
}

/** Clicks the choice, as a person does, and lets React draw. */
export async function chooseClient(root: FakeElement, client: ClientLabel): Promise<void> {
  const choices = choicesIn(root);
  const chosen = choices.find(({ label }) => label === norm(client))?.element;
  if (chosen === undefined) throw new Error(`the client choice does not offer ${client}`);
  answerRadioGroups(root);
  // A browser moves the dot of a radio group before it sends the click.
  if (isRadio(chosen)) for (const { element } of choices) element.checked = element === chosen;
  clickOn(chosen);
  await settle();
}
