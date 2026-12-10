// Synthetic transcript lines. Never a real transcript (spec: tests run on synthetic fixtures only).
export const SECRET_TEXT = 'SECRET-PROMPT-TEXT';

const T0 = Date.parse('2026-01-01T10:00:00Z');
export const at = (minutes: number): string => new Date(T0 + minutes * 60_000).toISOString();

export interface Usage {
  input?: number;
  read?: number;
  write5m?: number;
  write1h?: number;
  output?: number;
}

export function assistant(id: string, minutes: number, usage: Usage, stop: string | null = 'end_turn', blocks: object[] = []): string {
  return JSON.stringify({
    type: 'assistant',
    uuid: `${id}-${minutes}`,
    timestamp: at(minutes),
    message: {
      id,
      model: 'claude-sonnet-5-5',
      stop_reason: stop,
      content: [{ type: 'text', text: SECRET_TEXT }, ...blocks],
      usage: {
        input_tokens: usage.input ?? 0,
        cache_read_input_tokens: usage.read ?? 0,
        cache_creation_input_tokens: (usage.write5m ?? 0) + (usage.write1h ?? 0),
        output_tokens: usage.output ?? 0,
        cache_creation: { ephemeral_5m_input_tokens: usage.write5m ?? 0, ephemeral_1h_input_tokens: usage.write1h ?? 0 },
      },
    },
  });
}

const user = (minutes: number, extra: object): string =>
  JSON.stringify({ type: 'user', timestamp: at(minutes), ...extra });

export const typedPrompt = (minutes: number): string =>
  user(minutes, { origin: { kind: 'human' }, message: { role: 'user', content: [{ type: 'text', text: SECRET_TEXT }] } });

export const toolResult = (minutes: number): string =>
  user(minutes, { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: SECRET_TEXT }] } });

export const taskNotification = (minutes: number, toolUseId: string): string =>
  user(minutes, {
    origin: { kind: 'task-notification' },
    message: { role: 'user', content: `<task-notification><tool-use-id>${toolUseId}</tool-use-id>${SECRET_TEXT}</task-notification>` },
  });

export const compaction = (minutes: number): string =>
  JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: at(minutes) });

export const toolUse = (id: string, name: string, input: object = {}): object => ({ type: 'tool_use', id, name, input });

export const lines = (...entries: string[]): string => `${entries.join('\n')}\n`;
