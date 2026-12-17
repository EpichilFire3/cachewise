// Pure: each project's name and full path, derived once over every project so that a shared last folder is resolved in one place.

/** One log folder and, for each of its sessions, the working folders its log records and when it last wrote. */
export interface ProjectSessions {
  folder: string;
  sessions: { cwds: string[]; lastTs: number }[];
}

export interface ProjectName {
  name: string;
  /** null: no session of the log folder records a working folder. */
  path: string | null;
}

export const NO_FOLDER = 'folder not recorded';
export const NO_FOLDER_TIP = 'the log records no working folder';

/** How Claude Code names a log folder after a working folder: every character outside letters and digits becomes a dash. */
const encode = (cwd: string): string => cwd.replace(/[^a-zA-Z0-9]/g, '-');

const segmentsOf = (path: string): string[] => path.split(/[\\/]+/).filter(Boolean);

/** The working folder of a project: the one whose encoded form is the log folder's name, else the first of its latest session that records one. */
function pathOf({ folder, sessions }: ProjectSessions): string | null {
  const encoded = sessions.flatMap((s) => s.cwds).find((cwd) => encode(cwd) === folder);
  if (encoded) return encoded;
  const latest = sessions.filter((s) => s.cwds.length > 0).sort((a, b) => b.lastTs - a.lastTs)[0];
  return latest?.cwds[0] ?? null;
}

/**
 * The name of every project, by its log folder: the last folder of its working folder, and for projects that still share a name
 * one more parent folder each, round after round, until every name is distinct or a path has no folder left to add.
 */
export function projectNames(projects: ProjectSessions[]): Map<string, ProjectName> {
  const named = projects.map((p) => {
    const path = pathOf(p);
    return { folder: p.folder, path, segments: path === null ? [] : segmentsOf(path), depth: 1 };
  });
  const nameOf = (p: (typeof named)[number]): string => (p.segments.length === 0 ? (p.path ?? NO_FOLDER) : p.segments.slice(-p.depth).join('/'));
  const recorded = named.filter((p) => p.path !== null);
  for (let isChanged = true; isChanged; ) {
    isChanged = false;
    const counts = new Map<string, number>();
    for (const p of recorded) counts.set(nameOf(p), (counts.get(nameOf(p)) ?? 0) + 1);
    for (const p of recorded) {
      if ((counts.get(nameOf(p)) ?? 0) < 2 || p.depth >= p.segments.length) continue;
      p.depth++;
      isChanged = true;
    }
  }
  return new Map(named.map((p) => [p.folder, { name: p.path === null ? NO_FOLDER : nameOf(p), path: p.path }]));
}
