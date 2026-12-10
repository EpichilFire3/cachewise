export function NoLogs({ logDir }: { logDir: string }) {
  return (
    <p className="empty" role="status">
      No logs were found. Folder checked: <code>{logDir}</code>
    </p>
  );
}
