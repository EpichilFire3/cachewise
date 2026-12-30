import { describe, expect, it } from 'vitest';
import { type Scene, type SceneId, SCENES, type Stage, stageAt } from '../core/concept';
import { drawStage, firstStepOf, FRAME, stageTextAt, stepOf } from './conceptRig';
import { textIn } from './screens';

// Ticket #109, what the stage shows step by step: Behaviour 4 and 5 (Ping-free history), 6 (Thinner), 8 and 9 (Break
// preview) and 11 (Cache budget). A step is read at its still, its last moment, unless the case is about a change during
// the step.

/** Text with no space before a mark of punctuation, which textIn leaves where an element ends. */
const tidy = (text: string): string => text.replace(/\s+([.,?!%])/g, '$1');

function sceneOf(id: SceneId): Scene {
  const scene = SCENES.find((s) => s.id === id);
  if (scene === undefined) throw new Error(`there is no scene ${id}`);
  return scene;
}

interface Shown {
  stage: Stage;
  /** The text of the drawn stage. */
  text: string;
  /** Each run of text between two tags of the drawn stage. */
  pieces: string[];
}

/** A step of a scene at its still, 1 first; -1 is the last. */
function step(id: SceneId, place: number): Shown {
  const scene = sceneOf(id);
  const { still } = stepOf(firstStepOf(id) + (place > 0 ? place - 1 : scene.steps.length + place));
  const stage = stageAt(id, still - scene.start);
  const pieces = drawStage(stage)
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/<[^>]*>/)
    .map(textIn);
  return { stage, text: tidy(stageTextAt(still)), pieces };
}

/** The first and last moment of a step, 1 first, in milliseconds into its scene. */
function spanOf(id: SceneId, place: number): { first: number; last: number } {
  const found = sceneOf(id).steps[place - 1];
  if (found === undefined) throw new Error(`${id} has no step ${place}`);
  return { first: found.start, last: found.end - 1 };
}

/** The words the state chip can read that the stage shows. */
const chipOf = ({ pieces }: Shown): string[] => ['Working', 'Warm', 'Cold'].filter((word) => pieces.includes(word));

/** The status bar's size without its unit, and whether the stage shows it in tokens. */
function sizeOf({ stage, text }: Shown): { size: string; shown: boolean } {
  const size = stage.status.size.split(' ')[0] ?? '';
  return { size, shown: text.includes(`${size} tokens`) };
}

/** What is typed in the composer; empty when nothing is. */
const draftOf = ({ stage }: Shown): string => stage.draft ?? '';

const saidByPerson = ({ stage }: Shown): string[] => stage.lines.filter(({ who }) => who === 'you').map(({ text }) => text);

describe('Ping-free history', () => {
  const pings = ({ stage, pieces }: Shown): string[] =>
    stage.lines.filter(({ who, text }) => (who === 'ping' || /^(?:ping|pong)\b/i.test(text)) && pieces.includes(text)).map(({ text }) => text);

  it('keeps all four ping and pong rows while the message is in the composer', () => {
    const second = step('clean-history', 2);
    const message = draftOf(second);

    expect({ typed: message !== '' && second.text.includes(message), sent: saidByPerson(second).includes(message), pings: pings(second).length, folded: second.text.includes('4 pings removed') }).toEqual({
      typed: true,
      sent: false,
      pings: 4,
      folded: false,
    });
  });

  it('folds the pings in the step where the message is sent', () => {
    const message = draftOf(step('clean-history', 2));
    const third = step('clean-history', 3);

    expect({ sent: saidByPerson(third).includes(message), shown: third.text.includes(message), draft: draftOf(third), pings: pings(third), folded: third.text.includes('4 pings removed') }).toEqual({
      sent: true,
      shown: true,
      draft: '',
      pings: [],
      folded: true,
    });
  });

  it('says at its last step that the pings never enter the history', () => {
    expect(step('clean-history', -1).text).toContain('Pings kept the cache alive and never enter your history. The cached part still matches.');
  });
});

describe('Thinner', () => {
  it('has five steps', () => {
    expect(sceneOf('thinner').steps).toHaveLength(5);
  });

  it('counts its 1-hour cache down from 60 to 5 minutes in its first step', () => {
    const { first, last } = spanOf('thinner', 1);
    const minutes = [first, last].map((elapsed) => Math.round((stageAt('thinner', elapsed).status.left ?? Number.NaN) / 60_000));

    expect(minutes).toEqual([60, 5]);
  });

  const warm: { place: number; sentences: string[] }[] = [
    { place: 2, sentences: ['90K tokens of old test output rewritten to 10K, for ~$0.01', 'Thin copy ready, 80K tokens'] },
    { place: 3, sentences: ['Small chats are left alone: there is too little to save.'] },
  ];

  it.each(warm)('still uses the full, warm conversation at step $place', ({ place, sentences }) => {
    const shown = step('thinner', place);

    expect({ chip: chipOf(shown), ...sizeOf(shown), unsaid: sentences.filter((sentence) => !shown.text.includes(sentence)) }).toEqual({ chip: ['Warm'], size: '160K', shown: true, unsaid: [] });
  });

  it('goes cold at its fourth step', () => {
    expect(chipOf(step('thinner', 4))).toEqual(['Cold']);
  });

  it('reads only the thin copy at its last step', () => {
    const last = step('thinner', -1);

    expect({ chip: chipOf(last), ...sizeOf(last), saving: last.text.includes('~$0.64 instead of ~$1.28') }).toEqual({ chip: ['Warm'], size: '80K', shown: true, saving: true });
  });
});

describe('Break preview', () => {
  const BUTTONS = ['Add it', 'Not now'];
  const buttonsIn = ({ pieces }: Shown): string[] => BUTTONS.filter((name) => pieces.includes(name));

  it('has four steps', () => {
    expect(sceneOf('break-preview').steps).toHaveLength(4);
  });

  it('has the request typed and not sent at its first step', () => {
    const first = step('break-preview', 1);
    const request = draftOf(first);

    expect({ typed: request !== '' && first.text.includes(request), sent: saidByPerson(first).includes(request), popup: first.stage.popup, chip: chipOf(first), ...sizeOf(first) }).toEqual({
      typed: true,
      sent: false,
      popup: null,
      chip: ['Warm'],
      size: '160K',
      shown: true,
    });
  });

  it('shows the extra cost first and both buttons at its second step', () => {
    const second = step('break-preview', 2);
    const lines = ['Adding this tool breaks the cache: ~$0.77 extra', 'Next message: ~$0.80 with it, ~$0.03 without.'];

    expect({ lines: second.stage.popup?.lines, undrawn: lines.filter((line) => !second.text.includes(line)), buttons: buttonsIn(second) }).toEqual({ lines, undrawn: [], buttons: BUTTONS });
  });

  it('presses Not now, and no other button, in its third step', () => {
    const { first, last } = spanOf('break-preview', 3);
    const film = Array.from({ length: Math.ceil((last - first) / FRAME) }, (_, k) => stageAt('break-preview', first + k * FRAME));
    const pressed = film.flatMap(({ pointer }) => (pointer?.isPressed === true ? [pointer.target] : []));

    expect({ headline: film[0]?.popup?.lines[0], pressed: [...new Set(pressed)] }).toEqual({ headline: 'Adding this tool breaks the cache: ~$0.77 extra', pressed: ['not-now'] });
  });

  it('keeps the cache and drops the request at its last step', () => {
    const last = step('break-preview', -1);

    expect({
      popup: last.stage.popup,
      buttons: buttonsIn(last),
      draft: draftOf(last),
      said: last.text.includes('You added the tool in a new chat. This one keeps its cache.'),
      chip: chipOf(last),
      ...sizeOf(last),
    }).toEqual({ popup: null, buttons: [], draft: '', said: true, chip: ['Warm'], size: '160K', shown: true });
  });

  it('never says that breaking the cache costs nothing', () => {
    const texts = sceneOf('break-preview').steps.flatMap(({ caption, start, end }) => [caption, ...[start, end - 1].map((elapsed) => textIn(drawStage(stageAt('break-preview', elapsed))))]);

    // The space added at the end lets "$0 " match a text that ends in $0.
    expect(texts.filter((text) => /free|\$0 |no cost/i.test(`${text} `))).toEqual([]);
  });
});

describe('Cache budget', () => {
  const NAMES = ['refactor-auth', 'report-job', 'api-tests'];

  /** Each listed chat with its size without the unit. */
  const listed = ({ stage }: Shown): Record<string, string | undefined> => Object.fromEntries((stage.caches ?? []).map(({ name, size }) => [name, size.split(' ')[0]]));

  const fillOf = ({ stage }: Shown, name: string): number => stage.caches?.find((bar) => bar.name === name)?.fill ?? Number.NaN;

  it('has four steps', () => {
    expect(sceneOf('cache-budget').steps).toHaveLength(4);
  });

  it('lists three chats with bars in proportion to their sizes at its first step', () => {
    const first = step('cache-budget', 1);
    const longest = fillOf(first, 'refactor-auth');

    expect({
      listed: listed(first),
      undrawn: [...NAMES, '320K tokens', '210K tokens', '160K tokens'].filter((words) => !first.text.includes(words)),
      longest: longest > 0 && longest <= 1,
      reportJob: fillOf(first, 'report-job') / longest,
      apiTests: fillOf(first, 'api-tests') / longest,
    }).toEqual({
      listed: { 'refactor-auth': '320K', 'report-job': '210K', 'api-tests': '160K' },
      undrawn: [],
      longest: true,
      // 210 / 320 and 160 / 320.
      reportJob: expect.closeTo(0.656, 2) as unknown,
      apiTests: expect.closeTo(0.5, 2) as unknown,
    });
  });

  it('adds a full budget bar and leaves the list unchanged at its second step', () => {
    const [first, second] = [step('cache-budget', 1), step('cache-budget', 2)];

    expect({ before: first.text.includes('Cache budget:'), budget: second.stage.budget, drawn: second.text.includes('Cache budget: 690K wanted, 500K allowed'), caches: second.stage.caches }).toEqual({
      before: false,
      budget: { label: 'Cache budget: 690K wanted, 500K allowed', fill: 1 },
      drawn: true,
      caches: first.stage.caches,
    });
  });

  it('holds 480K of 500K tokens at its third step, with report-job empty', () => {
    const [first, third] = [step('cache-budget', 1), step('cache-budget', 3)];

    expect({
      drawn: third.text.includes('Cache budget: 480K of 500K tokens held'),
      fill: third.stage.budget?.fill,
      listed: listed(third),
      fills: NAMES.map((name) => fillOf(third, name)),
    }).toEqual({
      drawn: true,
      fill: expect.closeTo(0.96, 3) as unknown,
      listed: { 'refactor-auth': '320K', 'report-job': '0', 'api-tests': '160K' },
      fills: [fillOf(first, 'refactor-auth'), 0, fillOf(first, 'api-tests')],
    });
  });

  it('adds what a round of pings costs at its last step', () => {
    const [third, last] = [step('cache-budget', 3), step('cache-budget', 4)];
    const cost = '~$0.10 for each round of pings';

    expect({ before: third.text.includes(cost), after: last.text.includes(cost), budget: last.stage.budget, caches: last.stage.caches }).toEqual({
      before: false,
      after: true,
      budget: third.stage.budget,
      caches: third.stage.caches,
    });
  });

  it.each([{ place: 2 }, { place: 3 }, { place: 4 }])('draws the budget bar above the list of three chats at step $place', ({ place }) => {
    const { text } = step('cache-budget', place);
    const bar = text.indexOf('Cache budget:');

    // The last place each name is drawn at: the title bar may name one of the chats too.
    expect({ bar: bar >= 0, below: NAMES.filter((name) => text.lastIndexOf(name) > bar) }).toEqual({ bar: true, below: NAMES });
  });

  it('draws a full budget bar otherwise than an empty one', () => {
    const { stage } = step('cache-budget', 2);
    const drawnAt = (fill: number): string => drawStage({ ...stage, budget: { label: 'Cache budget', fill } });

    expect(drawnAt(0)).not.toBe(drawnAt(1));
  });
});
