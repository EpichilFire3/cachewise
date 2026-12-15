import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

/** What a PowerShell run left: its exit code and what it printed. */
interface ShellResult {
  code: number;
  stdout: string;
}

/**
 * The step that starts Windows PowerShell, passed in so a test run never starts one. `script` is constant command text and `input` is
 * the data the script reads from its standard input; it rejects when PowerShell cannot be started, and stops when `signal` aborts.
 */
export type RunPowerShell = (script: string, input: string, signal: AbortSignal) => Promise<ShellResult>;

/** What one channel did with a notify: it delivered, or why it could not. */
export type Attempt = { ok: true } | { ok: false; reason: string };

interface Toast {
  sessionId: string;
  title: string;
  body: string;
  /** Where a click goes: a vscode:// or an http:// address. */
  launch: string;
  /** A rewrite alert: it has a tag of its own, so it never replaces the session's notify notification. */
  isAlert?: boolean;
}

export interface WindowsStatus {
  /** Whether Windows PowerShell can be reached from the server. */
  available: boolean;
  hasEntry: boolean;
  hasIcon: boolean;
  /** The registry entry the first notification writes, and the icon file; null while PowerShell is not reachable. */
  entry: string;
  iconPath: string | null;
  /** Run in Windows PowerShell, it removes both. */
  removeCommand: string;
}

export interface WindowsChannel {
  send: (toast: Toast) => Promise<Attempt>;
  /** Tried once; a failure is the caller's to ignore (Failure 34). */
  remove: (sessionId: string) => Promise<void>;
  status: () => Promise<WindowsStatus>;
}

const SENDER = 'cachewise';
const ENTRY = `HKCU:\\Software\\Classes\\AppUserModelId\\${SENDER}`;
const ICON_FILE = 'cachewise-icon.png';
const SEND_LIMIT_MS = 20_000;
const REGISTERING_FAILED = 3;

/** The fixed phrases a Windows failure is logged as; a title or a path never reaches the log. */
const WINDOWS_REASONS = {
  notFound: 'PowerShell not found',
  registering: 'registering failed',
  sending: 'sending failed',
  tooSlow: 'took over 20 seconds',
} as const;

const REMOVE_COMMAND = `Remove-Item -ErrorAction SilentlyContinue -Path '${ENTRY}'; Remove-Item -ErrorAction SilentlyContinue -LiteralPath "$env:LOCALAPPDATA\\${ICON_FILE}"`;

// Everything foreign (title, text, address, id) arrives as base64 JSON on standard input and is read as data. The scripts below are
// constant text: nothing is ever joined into them.
const READ_INPUT = String.raw`$ErrorActionPreference = 'Stop'
$d = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())) | ConvertFrom-Json
$entry = '${ENTRY}'
$icon = Join-Path $env:LOCALAPPDATA '${ICON_FILE}'
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
`;

/** Writes whichever of the registry entry and the icon file is missing (exit 3 on failure), then shows the toast (exit 4). */
const SEND_SCRIPT = `${READ_INPUT}try {
  if (-not (Test-Path -LiteralPath $icon)) { [IO.File]::WriteAllBytes($icon, [Convert]::FromBase64String($d.icon)) }
  if (-not (Test-Path -LiteralPath $entry)) {
    $null = New-Item -Path $entry -Force
    Set-ItemProperty -Path $entry -Name DisplayName -Value '${SENDER}'
    Set-ItemProperty -Path $entry -Name IconUri -Value $icon
  }
} catch { exit ${REGISTERING_FAILED} }
try {
  $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
  $xml.LoadXml('<toast activationType="protocol"><visual><binding template="ToastGeneric"><image placement="appLogoOverride"/><text/><text/></binding></visual></toast>')
  $xml.DocumentElement.SetAttribute('launch', $d.launch)
  $xml.GetElementsByTagName('image').Item(0).SetAttribute('src', $icon)
  $xml.GetElementsByTagName('text').Item(0).AppendChild($xml.CreateTextNode($d.title)) | Out-Null
  $xml.GetElementsByTagName('text').Item(1).AppendChild($xml.CreateTextNode($d.body)) | Out-Null
  $toast = New-Object Windows.UI.Notifications.ToastNotification $xml
  $toast.Tag = $d.tag
  $toast.Group = '${SENDER}'
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${SENDER}').Show($toast)
} catch { exit 4 }
`;

const REMOVE_SCRIPT = `${READ_INPUT}[Windows.UI.Notifications.ToastNotificationManager]::History.Remove($d.tag, '${SENDER}', '${SENDER}')
`;

const STATUS_SCRIPT = `$entry = '${ENTRY}'
$icon = Join-Path $env:LOCALAPPDATA '${ICON_FILE}'
@{ entry = (Test-Path -LiteralPath $entry); icon = (Test-Path -LiteralPath $icon); iconPath = $icon } | ConvertTo-Json -Compress
`;

const RAMP = [[0x2b, 0x2a, 0x6b], [0x7a, 0x2a, 0x8f], [0xc4, 0x3a, 0x6e], [0xec, 0x7a, 0x2c], [0xf6, 0xc4, 0x43]];
const ICON_SIZE = 80;

/** The page icon's five ramp bands as a PNG square: Windows toasts take no SVG. */
function rampIcon(): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const frame = Buffer.alloc(8 + data.length + 4);
    frame.writeUInt32BE(data.length, 0);
    body.copy(frame, 4);
    frame.writeUInt32BE(crc32(body), 8 + data.length);
    return frame;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(ICON_SIZE, 0);
  header.writeUInt32BE(ICON_SIZE, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + ICON_SIZE * 3);
  for (let x = 0; x < ICON_SIZE; x++) row.set(RAMP[Math.floor((x * RAMP.length) / ICON_SIZE)] ?? [], 1 + x * 3);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: ICON_SIZE }, () => row)));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))]);
}

/** One toast per session and kind: a newer one with the same tag and group replaces it. */
const tagOf = (sessionId: string, isAlert = false): string =>
  createHash('sha256').update(isAlert ? `rewrite-alert:${sessionId}` : sessionId).digest('hex').slice(0, 32);

const asInput = (data: object): string => Buffer.from(JSON.stringify(data), 'utf8').toString('base64');

/** Where no PowerShell can be started: the default, so nothing that does not wire the real one starts a process. */
const unreachable: RunPowerShell = () => Promise.reject(new Error('no PowerShell step'));

export function createWindowsChannel(run: RunPowerShell = unreachable): WindowsChannel {
  return {
    send: async (toast) => {
      const controller = new AbortController();
      let timer: NodeJS.Timeout | undefined;
      const tooSlow = new Promise<Attempt>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve({ ok: false, reason: WINDOWS_REASONS.tooSlow });
        }, SEND_LIMIT_MS);
        timer.unref();
      });
      const input = asInput({ title: toast.title, body: toast.body, launch: toast.launch, tag: tagOf(toast.sessionId, toast.isAlert), icon: rampIcon().toString('base64') });
      const sent = run(SEND_SCRIPT, input, controller.signal).then(
        ({ code }): Attempt => {
          if (code === 0) return { ok: true };
          return { ok: false, reason: code === REGISTERING_FAILED ? WINDOWS_REASONS.registering : WINDOWS_REASONS.sending };
        },
        (): Attempt => ({ ok: false, reason: WINDOWS_REASONS.notFound }),
      );
      return Promise.race([sent, tooSlow]).finally(() => clearTimeout(timer));
    },
    remove: async (sessionId) => {
      await run(REMOVE_SCRIPT, asInput({ tag: tagOf(sessionId) }), AbortSignal.timeout(SEND_LIMIT_MS));
    },
    status: async () => {
      const none: WindowsStatus = { available: false, hasEntry: false, hasIcon: false, entry: ENTRY, iconPath: null, removeCommand: REMOVE_COMMAND };
      try {
        const { code, stdout } = await run(STATUS_SCRIPT, '', AbortSignal.timeout(SEND_LIMIT_MS));
        if (code !== 0) return none;
        const found = JSON.parse(stdout) as { entry?: unknown; icon?: unknown; iconPath?: unknown };
        return { ...none, available: true, hasEntry: found.entry === true, hasIcon: found.icon === true, iconPath: typeof found.iconPath === 'string' ? found.iconPath : null };
      } catch {
        return none;
      }
    },
  };
}
