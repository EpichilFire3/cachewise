// Title entries and subagent metadata files, in the shapes of the bundle's Externals section:
// a title entry is one JSON line with no timestamp; a metadata file sits beside the run's
// transcript with `.meta.json` in place of `.jsonl`.

export function aiTitle(text: string, sessionId: string): string {
  return JSON.stringify({ type: 'ai-title', aiTitle: text, sessionId });
}

export function customTitle(text: string, sessionId: string): string {
  return JSON.stringify({ type: 'custom-title', customTitle: text, sessionId });
}

/** A metadata file with every field the format carries; `fields` adds to them or overrides them. */
export function metaJson(fields: Record<string, unknown>): string {
  return JSON.stringify({ isBuiltIn: true, toolUseId: 'toolu_meta_1', model: 'claude-sonnet-5-5', ...fields });
}

/** Paths of a session file, a subagent run file and its metadata file under one project folder. */
export function runPaths(project: string, sessionId: string, runFile: string): { session: string; run: string; meta: string } {
  return {
    session: `${project}/${sessionId}.jsonl`,
    run: `${project}/${sessionId}/subagents/${runFile}.jsonl`,
    meta: `${project}/${sessionId}/subagents/${runFile}.meta.json`,
  };
}
