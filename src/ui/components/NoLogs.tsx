interface NoLogsProps {
  logDir: string;
}

export function NoLogs({ logDir }: NoLogsProps) {
  return (
    <p className="empty" role="status">
      No logs were found. Folder checked: <code>{logDir}</code>
    </p>
  );
}
