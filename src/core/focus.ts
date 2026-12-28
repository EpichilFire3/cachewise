// Pure: where a click on a Windows notification goes. The folder is read from the transcript when the click happens; the parse cache keeps each log's cwds for project names, but none is kept here.

interface Origin {
  /** The folder the session ran in, null when no entry names one. */
  folder: string | null;
  /** Whether the transcript records that the VS Code extension started the session. */
  isVsCode: boolean;
}

export const VSCODE_ENTRYPOINT = 'claude-vscode';

/** The session an entry was copied from when a session was forked; null for the session's own entry. */
export function copiedFrom(entry: object): string | null {
  const id = (entry as { forkedFrom?: { sessionId?: unknown } | null }).forkedFrom?.sessionId;
  return typeof id === 'string' && id ? id : null;
}

/** The client an entry says the session ran in; a copied entry speaks for its source, so it names none here. */
export function ownEntrypoint(entry: object): string | null {
  const { entrypoint } = entry as { entrypoint?: unknown };
  return copiedFrom(entry) === null && typeof entrypoint === 'string' && entrypoint ? entrypoint : null;
}

/** The first folder any entry names and the first entrypoint of the session's own; a log with neither reads as no folder, not from VS Code. */
export function sessionOrigin(text: string): Origin {
  let folder: string | null = null;
  let entrypoint: string | null = null;
  for (const line of text.split('\n')) {
    if (folder !== null && entrypoint !== null) break;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof entry !== 'object' || entry === null) continue;
    const { cwd } = entry as Record<string, unknown>;
    if (folder === null && typeof cwd === 'string' && cwd) folder = cwd;
    entrypoint ??= ownEntrypoint(entry);
  }
  return { folder, isVsCode: entrypoint === VSCODE_ENTRYPOINT };
}

/** The session-focus helper's address; `ipc` stays empty so the helper matches by folder (Technical constraints). */
export const focusUrl = (sessionId: string, folder: string): string =>
  `vscode://epichilfire3.claude-session-focus/focus?session=${encodeURIComponent(sessionId)}&ipc=&folder=${encodeURIComponent(folder)}`;

/** The fragment of a session's detail page, written one way by the interface's routes and by the address a Windows click opens. */
export const sessionFragment = (sessionId: string): string => `#/sessions/${encodeURIComponent(sessionId)}`;
