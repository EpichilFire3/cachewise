import type { Sentence } from '../../core/sessionSentence';
import { Tip } from './Tip';
import { WithWorkings } from './WithWorkings';

/** The sentences a session's page opens with, each figure with its working; in Accessible the workings print under their sentence, never inside it (Behaviour 34). */
export function SessionSentences({ sentences }: { sentences: Sentence[] }) {
  return (
    <>
      {sentences.map((sentence, i) => (
        <WithWorkings key={i}>
          <p>
            {sentence.map((part, j) =>
              typeof part === 'string' ? (
                part
              ) : (
                <Tip key={j} tip={part.working}>
                  {part.figure}
                </Tip>
              ),
            )}
          </p>
        </WithWorkings>
      ))}
    </>
  );
}
