import { routeFragment } from '../lib/route';

interface NoLogsProps {
  logDir: string;
  /** On the Guide itself, its own link would point at the page already open, so the sentence points up at its sections. */
  isInGuide?: boolean;
}

export function NoLogs({ logDir, isInGuide = false }: NoLogsProps) {
  return (
    <p className="empty" role="status">
      No logs were found. Folder checked: <code>{logDir}</code>. Logs appear once Claude Code has run a session. To see cachewise on made-up data, run <code>cachewise --demo</code>.{' '}
      {isInGuide ? (
        'The sections above explain what cachewise reads.'
      ) : (
        <>
          The <a href={routeFragment({ name: 'guide' })}>Guide</a> explains what cachewise reads.
        </>
      )}
    </p>
  );
}
