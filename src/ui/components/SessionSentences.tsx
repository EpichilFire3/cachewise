import type { Sentence as SentenceParts } from '../../core/sessionSentence';
import { Sentence } from './Sentence';
import { Tip } from './Tip';

/** The sentences a session's page opens with, each figure with its working; in Accessible the workings print under their sentence, never inside it (Behaviour 34). */
export function SessionSentences({ sentences }: { sentences: SentenceParts[] }) {
  return (
    <>
      {sentences.map((sentence, i) => (
        <Sentence key={i}>
          {sentence.map((part, j) =>
            typeof part === 'string' ? (
              part
            ) : (
              <Tip key={j} tip={part.working}>
                {part.figure}
              </Tip>
            ),
          )}
        </Sentence>
      ))}
    </>
  );
}
