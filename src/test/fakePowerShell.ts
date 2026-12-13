import type { RunPowerShell } from '../server/windowsNotify';

// A fake of the step that starts Windows PowerShell, the external boundary ticket #28 declares. It speaks
// the bundle's adapter contract: a call with no input asks for the status, any other input is base64 of
// UTF-8 JSON, a toast to send or the tag of one to remove. It starts nothing.

type Answer = () => ReturnType<RunPowerShell>;

export interface SendInput {
  title: string;
  body: string;
  launch: string;
  tag: string;
  /** base64 of a PNG file. */
  icon: string;
}

export interface RemoveInput {
  tag: string;
}

export interface StatusOutput {
  entry: boolean;
  icon: boolean;
  iconPath: string;
}

export const ICON_PATH = 'C:\\Users\\u\\AppData\\Local\\example\\icon-qx7.png';

/** The toast of a session, as the server hands it to the Windows channel. */
export const TOAST = {
  sessionId: 'sess-1',
  title: 'Compaction study',
  body: '10 minutes left before cold',
  launch: 'http://127.0.0.1:4321/#/sessions/sess-1',
};

export const exits =
  (code: number, stdout = ''): Answer =>
  () =>
    Promise.resolve({ code, stdout });

export const cannotStart: Answer = () => Promise.reject(new Error('spawn powershell.exe ENOENT'));

/** Succeeds once ms have passed on setTimeout, even when it was told to stop: a notification that shows after its limit. */
export const exitsAfter =
  (ms: number): Answer =>
  () =>
    new Promise((resolve) => {
      setTimeout(() => resolve({ code: 0, stdout: '' }), ms);
    });

export const statusOutput = (fields: Partial<StatusOutput> = {}): string =>
  JSON.stringify({ entry: true, icon: true, iconPath: ICON_PATH, ...fields });

export interface FakeShell {
  run: RunPowerShell;
  /** The command text of every call, in order. */
  scripts: string[];
  sends: SendInput[];
  sendSignals: AbortSignal[];
  removes: RemoveInput[];
  /** The first send, once it is asked for. */
  sent: Promise<SendInput>;
  /** The first removal, once it is asked for. */
  removed: Promise<RemoveInput>;
}

/** Every operation succeeds unless an answer is given for it. */
export function fakePowerShell(answers: { send?: Answer; remove?: Answer; status?: Answer } = {}): FakeShell {
  const scripts: string[] = [];
  const sends: SendInput[] = [];
  const sendSignals: AbortSignal[] = [];
  const removes: RemoveInput[] = [];
  let onSend: (input: SendInput) => void = () => undefined;
  let onRemove: (input: RemoveInput) => void = () => undefined;
  const sent = new Promise<SendInput>((resolve) => {
    onSend = resolve;
  });
  const removed = new Promise<RemoveInput>((resolve) => {
    onRemove = resolve;
  });

  const run: RunPowerShell = (script, input, signal) => {
    scripts.push(script);
    if (input === '') return (answers.status ?? exits(0, statusOutput()))();
    const data = JSON.parse(Buffer.from(input, 'base64').toString('utf8')) as SendInput | RemoveInput;
    if ('title' in data) {
      sends.push(data);
      sendSignals.push(signal);
      onSend(data);
      return (answers.send ?? exits(0))();
    }
    removes.push(data);
    onRemove(data);
    return (answers.remove ?? exits(0))();
  };

  return { run, scripts, sends, sendSignals, removes, sent, removed };
}
