import { Icon } from './Icon';

/** What a copy button holds: the copy icon and its word, then the check and "Copied". The button keeps the width of the longer word, so nothing beside it moves. */
export function CopyLabel({ idle, isCopied }: { idle: string; isCopied: boolean }) {
  return (
    <>
      <Icon name={isCopied ? 'check' : 'copy'} />
      <span className="hold copy-word" data-hold={idle}>
        <span>{isCopied ? 'Copied' : idle}</span>
      </span>
    </>
  );
}
