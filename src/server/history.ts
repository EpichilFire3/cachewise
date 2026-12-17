import { constants } from 'node:fs';
import { access, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ModelPrice, PriceFile } from '../core/pricing';
import { buildSession, WAKE_CAUSES, type RunTask, type SessionView, type WakeCause } from '../core/sessions';
import { projectNames, type ProjectName, type ProjectSessions } from '../core/projects';
import { parseTranscript, type ParsedFile } from '../core/transcript';
import shipped from './prices.json';
import { loadParseCache, lookup, saveParseCache, type ParseCache } from './parseCache';

export interface ParseReport {
  linesRead: number;
  skipped: number;
  otherUser: number;
  orphanNotifications: number;
  unsplitWrites: number;
  negativeGaps: number;
  wakeCauses: Record<WakeCause, number>;
}

export interface History {
  logDir: string;
  found: boolean;
  sessions: SessionView[];
  report: ParseReport;
  prices: PriceFile;
  filesTotal: number;
  /** Files read from disk this load; the rest came from the parse cache. */
  filesRead: number;
  /** Newest modification time among each session's own file and its subagent run files, by session id. */
  activity: Record<string, number>;
}

interface Source {
  path: string;
  project: string;
  id: string;
  parentId: string | null;
}

function isModelPrice(v: unknown): v is ModelPrice {
  if (typeof v !== 'object' || v === null) return false;
  const p = v as Record<string, unknown>;
  const numbers = ['inputPerM', 'outputPerM', 'write5mMult', 'write1hMult', 'readMult'];
  return numbers.every((k) => typeof p[k] === 'number') && typeof p.checked === 'string' && typeof p.verified === 'boolean';
}

/** The user's price file, parsed at the edge: an entry that is not a ModelPrice falls back to the shipped entry for that model. */
async function loadPrices(homeDir: string): Promise<PriceFile> {
  let data: unknown;
  try {
    data = JSON.parse(await readFile(join(homeDir, 'prices.json'), 'utf8'));
  } catch {
    return shipped;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return shipped;
  const prices: PriceFile = {};
  for (const [model, entry] of Object.entries(data)) {
    const price = isModelPrice(entry) ? entry : Object.hasOwn(shipped, model) ? shipped[model as keyof typeof shipped] : undefined;
    if (price) prices[model] = price;
  }
  return prices;
}

/** A subagent run's task from the metadata file beside its transcript; null when it is missing, unreadable or has no description (Failure 56). */
async function loadTask(transcriptPath: string): Promise<RunTask | null> {
  let meta: unknown;
  try {
    meta = JSON.parse(await readFile(transcriptPath.replace(/\.jsonl$/, '.meta.json'), 'utf8'));
  } catch {
    return null;
  }
  if (typeof meta !== 'object' || meta === null || Array.isArray(meta)) return null;
  const { description, agentType } = meta as Record<string, unknown>;
  if (typeof description !== 'string' || !description.trim()) return null;
  return { description: description.trim(), agentType: typeof agentType === 'string' && agentType.trim() ? agentType.trim() : null };
}

async function listJsonl(dir: string): Promise<string[]> {
  const names = await readdir(dir).catch(() => [] as string[]);
  return names.filter((n) => n.endsWith('.jsonl')).sort();
}

async function listSources(logDir: string): Promise<Source[]> {
  const sources: Source[] = [];
  const projects = await readdir(logDir, { withFileTypes: true }).catch(() => []);
  for (const project of projects.filter((p) => p.isDirectory())) {
    const projectDir = join(logDir, project.name);
    for (const file of await listJsonl(projectDir)) {
      const id = file.slice(0, -'.jsonl'.length);
      sources.push({ path: join(projectDir, file), project: project.name, id, parentId: null });
      for (const run of await listJsonl(join(projectDir, id, 'subagents'))) {
        sources.push({ path: join(projectDir, id, 'subagents', run), project: project.name, id: run.slice(0, -'.jsonl'.length), parentId: id });
      }
    }
  }
  return sources;
}

/** One transcript's part of the signature: its modification time and whether it can be read, so a file that becomes readable (or stops being) changes the signature. A file whose stat fails counts as time 0. */
async function fileSignature(path: string): Promise<string> {
  const st = await stat(path).catch(() => null);
  if (!st) return '0';
  const readable = await access(path, constants.R_OK).then(() => 'r', () => 'x');
  return `${st.mtimeMs}:${readable}`;
}

/** The path, modification time and readability of every transcript: when it is unchanged, so is the history a load would build. */
export async function scanSignature(logDir: string): Promise<string> {
  const sources = await listSources(logDir);
  const parts = await Promise.all(sources.map((s) => fileSignature(s.path)));
  return sources.map((s, i) => `${s.path}:${parts[i]}`).join('\n');
}

export async function loadHistory(logDir: string, homeDir: string): Promise<History> {
  const prices = await loadPrices(homeDir);
  const cache = await loadParseCache(homeDir);
  const next: ParseCache = {};
  const sources = await listSources(logDir);
  const parsedBy = new Map<Source, ParsedFile>();
  const mtimeOf = new Map<Source, number>();
  let filesRead = 0;

  for (const source of sources) {
    // Stat before reading: a file that changes mid-read then has a newer mtime and is read again next scan.
    let mtimeMs: number;
    try {
      ({ mtimeMs } = await stat(source.path));
    } catch {
      // A dangling link or a file removed since the listing: the rest of the folder still loads, and the scan signature sees it return.
      continue;
    }
    let parsed = lookup(cache, source.path, mtimeMs);
    if (!parsed) {
      let text: string;
      try {
        text = await readFile(source.path, 'utf8');
      } catch {
        // A file that stats but cannot be read (permissions, removed since the stat): skipped like the one above. Only the two I/O calls are guarded; a parser error still propagates.
        continue;
      }
      parsed = parseTranscript(text);
      filesRead++;
    }
    next[source.path] = { mtimeMs, parsed };
    parsedBy.set(source, parsed);
    mtimeOf.set(source, mtimeMs);
  }
  if (filesRead > 0 || Object.keys(cache).length !== Object.keys(next).length) await saveParseCache(homeDir, next);

  const report: ParseReport = {
    linesRead: 0, skipped: 0, otherUser: 0, orphanNotifications: 0, unsplitWrites: 0, negativeGaps: 0,
    wakeCauses: Object.fromEntries(WAKE_CAUSES.map((c) => [c, 0])) as Record<WakeCause, number>,
  };
  for (const parsed of parsedBy.values()) {
    report.linesRead += parsed.counts.linesRead;
    report.skipped += parsed.counts.skipped;
    report.otherUser += parsed.counts.otherUser;
    report.orphanNotifications += parsed.counts.orphanNotifications;
    report.unsplitWrites += parsed.counts.unsplitWrites;
  }

  // A project is one log folder; every name is derived here, once, so a shared last folder is resolved across all of them.
  const projects = new Map<string, ProjectSessions>();
  for (const [source, parsed] of parsedBy) {
    if (source.parentId) continue;
    const project = projects.get(source.project) ?? { folder: source.project, sessions: [] };
    project.sessions.push({ cwds: parsed.cwds, lastTs: parsed.lastTs });
    projects.set(source.project, project);
  }
  const names = projectNames([...projects.values()]);
  const sessions: SessionView[] = [];
  const activity: Record<string, number> = {};
  for (const [source, parsed] of parsedBy) {
    if (source.parentId) continue;
    const runs = sources.filter((s) => s.parentId === source.id && s.project === source.project && parsedBy.has(s));
    const children = await Promise.all(runs.map(async (s) => ({ id: s.id, parsed: parsedBy.get(s) as ParsedFile, task: await loadTask(s.path) })));
    const { view, counts } = buildSession(source.id, source.project, parsed, children, prices);
    const { name, path } = names.get(source.project) as ProjectName;
    view.project = name;
    view.projectPath = path;
    sessions.push(view);
    activity[source.id] = Math.max(...[source, ...runs].map((s) => mtimeOf.get(s) ?? 0));
    report.negativeGaps += counts.negativeGaps;
    for (const cause of WAKE_CAUSES) report.wakeCauses[cause] += counts.wakeCauses[cause];
  }
  // A fork names its source by id; the name is known only once every session is built.
  const byId = new Map(sessions.map((s) => [s.id, s]));
  for (const s of sessions) {
    const source = s.forkedFrom && byId.get(s.forkedFrom.id);
    if (s.forkedFrom && source) s.forkedFrom.session = { title: source.title, project: source.project, startTs: source.startTs };
  }
  return { logDir, found: sessions.length > 0, sessions, report, prices, filesTotal: sources.length, filesRead, activity };
}
