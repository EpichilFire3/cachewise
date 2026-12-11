import { assistant, type Usage } from './jsonl';

// Assistant lines whose model field is any JSON value, or absent, for the model id tests (ticket #18).

type Entry = { message: Record<string, unknown> };

/** An assistant line whose message.model is set to any JSON value, string or not. */
export function modelLine(id: string, at: number, model: unknown, usage: Usage, stop = 'tool_use'): string {
  const entry = JSON.parse(assistant({ id, at, usage, stop })) as Entry;
  entry.message['model'] = model;
  return JSON.stringify(entry);
}

/** An assistant line with no model field. */
export function noModelLine(id: string, at: number): string {
  const entry = JSON.parse(assistant({ id, at })) as Entry;
  delete entry.message['model'];
  return JSON.stringify(entry);
}
