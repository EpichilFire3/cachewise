import { describe, expect, it } from 'vitest';
import { type SceneId, SCENES, type Stage, stageAt } from '../core/concept';
import { drawStage, firstStepOf, stageTextAt, stepOf } from './conceptRig';
import { textIn } from './screens';

// Ticket #102, Behaviour 76 to 79: what each scene shows, step by step, and Behaviour 1's three words on the state
// chip. A step is read at its still, its last moment. Where the ticket says the stage reads a sentence it is looked for
// on the drawn stage alone; the spec's other sentences may stand on the stage or in the step's caption.

/** Text with no space before a mark of punctuation, which textIn leaves where an element ends. */
const tidy = (text: string): string => text.replace(/\s+([.,?!%])/g, '$1');

interface Shown {
  stage: Stage;
  /** The text of the drawn stage. */
  text: string;
  /** Each run of text between two tags of the drawn stage. */
  pieces: string[];
  /** The stage's text and the step's caption. */
  said: string;
}

/** The steps of a scene, each at its still. */
function stepsOf(id: SceneId): Shown[] {
  const scene = SCENES.find((s) => s.id === id);
  if (scene === undefined) throw new Error(`there is no scene ${id}`);
  return scene.steps.map(({ caption }, k) => {
    const { still } = stepOf(firstStepOf(id) + k);
    const stage = stageAt(id, still - scene.start);
    const text = tidy(stageTextAt(still));
    return { stage, text, pieces: piecesOf(drawStage(stage)), said: `${text} ${caption}` };
  });
}

function piecesOf(markup: string): string[] {
  return markup
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/<[^>]*>/)
    .map(textIn)
    .filter((piece) => piece !== '');
}

/** A step of a scene, 1 first; -1 is the last and -2 the one before it. */
function step(id: SceneId, place: number): Shown {
  const found = stepsOf(id).at(place > 0 ? place - 1 : place);
  if (found === undefined) throw new Error(`${id} has no step ${place}`);
  return found;
}

describe('the sentences of a scene', () => {
  const scenes: { id: SceneId; sentences: string[] }[] = [
    { id: 'save', sentences: ['Save this for when you come back?', 'Saved 14:07, 142K tokens, 310 MB', '0 tokens re-read'] },
    { id: 'keep-warm', sentences: ["I'll be back at 14:15", 'Keeping warm until 14:15, 9 pings, ~$0.19', '~$0.04 instead of ~$1.06'] },
    {
      id: 'flush',
      sentences: ['You are out of quota until 18:00.', 'You cannot use these until then. Free them for others?', 'Freed 1.1M tokens of provider memory.'],
    },
    { id: 'auto-flush', sentences: ['Context is full. Summarising.', 'The old cache is useless after a summary, so it is dropped at once.'] },
    {
      id: 'auto',
      sentences: ['It reads your history: most breaks last 20 to 40 minutes.', 'Working hours: 1-hour cache', '12% less re-reading, with nothing to set.'],
    },
    { id: 'clean-history', sentences: ['4 pings removed', 'Pings kept the cache alive and never enter your history. The cached part still matches.'] },
  ];

  it.each(scenes)('are all said, in the order of its steps: $id', ({ id, sentences }) => {
    const said = stepsOf(id).map((shown) => shown.said);
    const places = sentences.map((sentence) => said.findIndex((text) => text.includes(sentence)));

    expect({ unsaid: sentences.filter((_, k) => places[k] === -1), places }).toEqual({ unsaid: [], places: places.toSorted((a, b) => a - b) });
  });
});

describe('Save on idle', () => {
  it('counts the cache down in its first step', () => {
    const end = SCENES.find(({ id }) => id === 'save')?.steps[0]?.end ?? Number.NaN;
    const [from, to] = [stageAt('save', 0), stageAt('save', end - 1)].map(({ status }) => status.left ?? Number.NaN);

    expect(to).toBeLessThan(from ?? Number.NaN);
  });

  it('asks in a popup at its second step, with the buttons Save and Not now', () => {
    const { text, pieces } = step('save', 2);

    expect({ asks: text.includes('Save this for when you come back?'), buttons: ['Save', 'Not now'].filter((name) => pieces.includes(name)) }).toEqual({
      asks: true,
      buttons: ['Save', 'Not now'],
    });
  });

  it('shows the save slot at its third step', () => {
    expect(step('save', 3).text).toContain('Saved 14:07, 142K tokens, 310 MB');
  });

  it('keeps the save when the cache has expired', () => {
    const { stage, text } = step('save', -2);

    expect({ state: stage.status.state, saved: text.includes('Saved 14:07, 142K tokens, 310 MB') }).toEqual({ state: 'cold', saved: true });
  });

  it('reads 0 tokens re-read at its last step', () => {
    expect(step('save', -1).text).toContain('0 tokens re-read');
  });
});

describe('Keep warm until', () => {
  const sentences: { part: string; sentence: string }[] = [
    { part: 'the picker', sentence: "I'll be back at 14:15" },
    { part: 'the status bar', sentence: 'Keeping warm until 14:15, 9 pings, ~$0.19' },
  ];

  it.each(sentences)('shows on the stage what $part reads', ({ sentence }) => {
    expect(stepsOf('keep-warm').filter(({ text }) => text.includes(sentence))).not.toEqual([]);
  });

  it('has the state chip read Warm at its last step', () => {
    expect(step('keep-warm', -1).pieces).toContain('Warm');
  });
});

describe('Free your caches', () => {
  it('fills the quota bar in its first step', () => {
    const { stage } = step('flush', 1);

    expect(stage.quota ?? Number.NaN).toBeGreaterThan(stageAt('flush', 0).quota ?? Number.NaN);
  });

  it('lists three chats with their cached sizes beside the question and its button', () => {
    const { stage, text } = step('flush', 2);
    const listed = (stage.caches ?? []).filter(({ name, size }) => text.includes(name) && text.includes(size));

    expect({ listed: listed.length, held: listed.every(({ fill }) => fill > 0), button: text.includes('Flush 3 caches') }).toEqual({ listed: 3, held: true, button: true });
  });

  it('has all three cache bars empty at its third step', () => {
    expect(step('flush', 3).stage.caches?.map(({ fill }) => fill)).toEqual([0, 0, 0]);
  });

  it('draws an empty bar otherwise than a full one', () => {
    const { stage } = step('flush', 2);
    const drawnAt = (fill: number): string => drawStage({ ...stage, caches: (stage.caches ?? []).map((bar) => ({ ...bar, fill })) });

    expect(drawnAt(0)).not.toBe(drawnAt(1));
  });

  it('reads how much was freed at its last step', () => {
    expect(step('flush', -1).text).toContain('Freed 1.1M tokens of provider memory.');
  });
});

describe('Flush on summary', () => {
  it('folds the transcript into fewer lines, with a 12K summary', () => {
    const [first, last] = [step('auto-flush', 1), step('auto-flush', -1)];

    expect({ folded: last.stage.lines.length < first.stage.lines.length, summary: /\b12K\b/.test(last.text) }).toEqual({ folded: true, summary: true });
  });

  it('shows the old 180K cache flushed on the stage', () => {
    const flushed = stepsOf('auto-flush').filter(({ text }) => /\b180K\b[^.]*\bflushed\b|\bflushed\b[^.]*\b180K\b/i.test(text));

    expect(flushed).not.toEqual([]);
  });

  it('goes from a cache of 180K to a new one of 12K', () => {
    const sizes = stepsOf('auto-flush').map(({ stage }) => /\b(?:180|12)K\b/.exec(stage.status.size)?.[0]);

    expect({ old: sizes.includes('180K'), now: sizes.at(-1) }).toEqual({ old: true, now: '12K' });
  });
});

describe('Auto mode', () => {
  it('offers five modes in its first step', () => {
    const { pieces } = step('auto', 1);

    expect(['Off', '5 min', '1 hour', 'Keep warm', 'Auto'].filter((mode) => !pieces.includes(mode))).toEqual([]);
  });

  it('has Auto picked once the pointer has pressed it, and not before', () => {
    const modes = [stageAt('auto', 0), step('auto', 1).stage].map(({ mode }) => mode?.toLowerCase() === 'auto');

    expect(modes).toEqual([false, true]);
  });

  it('shows its three rows together on the stage', () => {
    const rows = ['Working hours: 1-hour cache', 'Lunch: keep warm', 'Evenings: save and let go'];

    expect(stepsOf('auto').filter(({ text }) => rows.every((row) => text.includes(row)))).not.toEqual([]);
  });
});

describe('Ping-free history', () => {
  const pings = ({ stage }: Shown): string[] => stage.lines.filter(({ who, text }) => who === 'ping' || /^(?:ping|pong)\b/i.test(text)).map(({ text }) => text);

  it('shows four ping and pong rows in its first step', () => {
    expect(pings(step('clean-history', 1))).toHaveLength(4);
  });

  it('holds no ping or pong row at its third step', () => {
    const before = pings(step('clean-history', 1));
    const third = step('clean-history', 3);

    expect({ rows: pings(third), drawn: before.filter((text) => third.pieces.includes(text)) }).toEqual({ rows: [], drawn: [] });
  });

  it('reads 4 pings removed at its third step', () => {
    expect(step('clean-history', 3).text).toContain('4 pings removed');
  });
});

describe('the state chip', () => {
  const states: { state: Stage['status']['state']; word: string }[] = [
    { state: 'working', word: 'Working' },
    { state: 'waiting', word: 'Warm' },
    { state: 'cold', word: 'Cold' },
  ];

  it.each(states)('names the state $state with the one word $word', ({ state, word }) => {
    const { stage } = step('save', 1);
    const pieces = piecesOf(drawStage({ ...stage, status: { ...stage.status, state } }));

    expect(['Working', 'Warm', 'Cold'].filter((name) => pieces.includes(name))).toEqual([word]);
  });
});
