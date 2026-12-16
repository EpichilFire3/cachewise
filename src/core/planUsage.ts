/** One limit of the subscription as Claude Code's /usage prints it: the session or one weekly limit. */
export interface UsageLine {
  /** "session", or the weekly limit's own label from its brackets, for example "all models". */
  label: string;
  percent: number;
  /** The reset text as printed; null when it is missing or breaks the 60-character rule, which Live shows as "reset time not read". */
  reset: string | null;
}

/** What one press of Check plan usage answers; it goes back to that page only and is never kept. */
export type PlanUsage = { ok: true; at: number; lines: UsageLine[] } | { ok: false; at: number; message: string };

const LINE = /^(?:Current (session)|Current week \(([^)]+)\)): *(\d+)% used\b(.*)$/;
const RESETS = /\bresets +(.*)$/;

// The reset text reaches the page as printed, so anything beyond this alphabet or length is not shown (Behaviour 41).
const SAFE_RESET = /^[A-Za-z0-9 ,:()/_-]{1,60}$/;

/** The session line and each weekly line of `claude /usage`, or null when there is no session line. Everything else in the output is dropped. */
export function parsePlanUsage(output: string): UsageLine[] | null {
  const lines = output.split(/\r?\n/).flatMap((text): UsageLine[] => {
    const match = LINE.exec(text.trim());
    if (!match) return [];
    const reset = RESETS.exec(match[4] ?? '')?.[1]?.trim() ?? '';
    return [{ label: match[1] ?? match[2] ?? '', percent: Number(match[3]), reset: SAFE_RESET.test(reset) ? reset : null }];
  });
  return lines.some((line) => line.label === 'session') ? lines : null;
}
