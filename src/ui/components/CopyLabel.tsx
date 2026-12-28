import { Icon } from './Icon';

/** What a copy button holds: the copy icon and its word, then the check and "Copied". The button keeps the width of the longer word, so nothing beside it moves. `wordClass` marks the word as part of whatever hides or shows the button. */
export function CopyLabel({ idle, isCopied, wordClass }: { idle: string; isCopied: boolean; wordClass?: string }) {
  return (
    <>
      <Icon name={isCopied ? 'check' : 'copy'} />
      <span className="hold copy-word" data-hold={idle}>
        <span className={wordClass}>{isCopied ? 'Copied' : idle}</span>
      </span>
    </>
  );
}
