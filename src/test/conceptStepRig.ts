import { type Scene, type SceneId, SCENES, type Stage, stageAt } from '../core/concept';
import { drawStage, firstStepOf, stageTextAt, stepOf } from './conceptRig';
import { textIn } from './screens';

// The steps of a concept scene as the tests of its stage read them: each at its still, its last moment.

/** Text with no space before a mark of punctuation, which textIn leaves where an element ends. */
const tidy = (text: string): string => text.replace(/\s+([.,?!%])/g, '$1');

export function sceneOf(id: SceneId): Scene {
  const scene = SCENES.find((s) => s.id === id);
  if (scene === undefined) throw new Error(`there is no scene ${id}`);
  return scene;
}

export interface Shown {
  stage: Stage;
  /** The text of the drawn stage. */
  text: string;
  /** Each run of text between two tags of the drawn stage. */
  pieces: string[];
  /** The stage's text and the step's caption. */
  said: string;
}

/** Each run of text between two tags of the markup. */
export function piecesOf(markup: string): string[] {
  return markup
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/<[^>]*>/)
    .map(textIn)
    .filter((piece) => piece !== '');
}

/** The steps of a scene, each at its still. */
export function stepsOf(id: SceneId): Shown[] {
  const scene = sceneOf(id);
  return scene.steps.map(({ caption }, k) => {
    const { still } = stepOf(firstStepOf(id) + k);
    const stage = stageAt(id, still - scene.start);
    const text = tidy(stageTextAt(still));
    return { stage, text, pieces: piecesOf(drawStage(stage)), said: `${text} ${caption}` };
  });
}

/** A step of a scene, 1 first; -1 is the last and -2 the one before it. */
export function step(id: SceneId, place: number): Shown {
  const found = stepsOf(id).at(place > 0 ? place - 1 : place);
  if (found === undefined) throw new Error(`${id} has no step ${place}`);
  return found;
}
