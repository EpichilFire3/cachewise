import { Icon } from './Icon';

/** What a copy button holds: the copy icon and its word, then the check and "Copied", or "Copy by hand" after a refused clipboard. The button keeps the width of the longer of its word and "Copied", so nothing beside it moves; "Copy by hand" needs a word at least that wide. */
export function CopyLabel({ idle, isCopied, isRefused = false }: { idle: string; isCopied: boolean; isRefused?: boolean }) {
  return (
    <>
      <Icon name={isCopied ? 'check' : 'copy'} />
      <span className="hold copy-word" data-hold={idle}>
        <span>{isCopied ? 'Copied' : isRefused ? 'Copy by hand' : idle}</span>
      </span>
    </>
  );
}
