import type { Sentence } from '../../core/sessionSentence';
import { Count, Dollars } from './Figure';

/** The sentences a session's page opens with, each rounded figure with its tooltip. */
export function SessionSentences({ sentences }: { sentences: Sentence[] }) {
  return (
    <>
      {sentences.map((sentence, i) => (
        <p key={i}>
          {sentence.map((part, j) => (typeof part === 'string' ? part : 'count' in part ? <Count key={j} n={part.count} /> : <Dollars key={j} cost={part.cost} />))}
        </p>
      ))}
    </>
  );
}
