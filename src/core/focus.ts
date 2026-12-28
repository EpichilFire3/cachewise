// Pure: where a click on a Windows notification goes. The folder is read from the transcript when the click happens; the parse cache keeps each log's cwds for project names, but none is kept here.

interface Origin {
  /** The folder the session ran in, null when no entry names one. */
  folder: string | null;
  /** Whether the transcript records that the VS Code extension started the session. */
  isVsCode: boolean;
}

export const VSCODE_ENTRYPOINT = 'claude-vscode';

/** The first entries that name a folder and an entrypoint; a log with neither reads as no folder, not from VS Code. */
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
    const { cwd, entrypoint: from } = entry as Record<string, unknown>;
    if (folder === null && typeof cwd === 'string' && cwd) folder = cwd;
    if (entrypoint === null && typeof from === 'string') entrypoint = from;
  }
  return { folder, isVsCode: entrypoint === VSCODE_ENTRYPOINT };
}

/** The session-focus helper's address; `ipc` stays empty so the helper matches by folder (Technical constraints). */
export const focusUrl = (sessionId: string, folder: string): string =>
  `vscode://epichilfire3.claude-session-focus/focus?session=${encodeURIComponent(sessionId)}&ipc=&folder=${encodeURIComponent(folder)}`;

/** The fragment of a session's detail page, written one way by the interface's routes and by the address a Windows click opens. */
export const sessionFragment = (sessionId: string): string => `#/sessions/${encodeURIComponent(sessionId)}`;
