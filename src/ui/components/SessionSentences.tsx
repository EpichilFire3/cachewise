import type { Sentence } from '../../core/sessionSentence';
import { Tip } from './Tip';
import { WorkedParagraph } from './WorkedParagraph';

/** The sentences a session's page opens with, each figure with its working. */
export function SessionSentences({ sentences }: { sentences: Sentence[] }) {
  return (
    <>
      {sentences.map((sentence, i) => (
        <WorkedParagraph key={i}>
          {sentence.map((part, j) =>
            typeof part === 'string' ? (
              part
            ) : (
              <Tip key={j} tip={part.working}>
                {part.figure}
              </Tip>
            ),
          )}
        </WorkedParagraph>
      ))}
    </>
  );
}
