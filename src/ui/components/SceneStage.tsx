import type { CSSProperties, ReactNode } from 'react';
import type { Stage, Target } from '../../core/concept';
import { Icon } from './Icon';
import { StateChip } from './StateChip';

const SPEAKER = { you: 'You', agent: 'Agent', note: null, ping: null } as const;
const MODES = ['Off', '5 min', '1 hour', 'Keep warm', 'Auto'];

/** A button of the mock window: drawn, never a control, so pressing it does nothing. The drawn pointer stands on the one it is making for. */
function Mock({ pointer, target, isOn = false, children }: { pointer: Stage['pointer']; target?: Target; isOn?: boolean; children: ReactNode }) {
  const aimed = pointer && pointer.target === target ? pointer : null;
  return (
    <span className={`mock${isOn ? ' on' : ''}${aimed?.isPressed ? ' pressed' : ''}`}>
      {children}
      {aimed && (
        <svg className="mock-pointer" viewBox="0 0 24 24" aria-hidden="true" style={{ '--away': 1 - aimed.reach } as CSSProperties}>
          <path d="M4 2l16 11h-9l-4 8z" />
        </svg>
      )}
    </span>
  );
}

/** The mock agent window at one moment: title bar, transcript and its panels, composer, status bar. */
export function SceneStage({ stage }: { stage: Stage }) {
  const { session, lines, draft, status, popup, slot, picker, quota, caches, budget, mode, rows, hasKeepWarmButton, pointer } = stage;
  return (
    <div className="window">
      <div className="window-title">
        <Icon name="terminal" /> {session}
      </div>
      <div className="window-body">
        {lines.length > 0 && (
          <ul className="transcript">
            {lines.map((line, i) => (
              <li key={`${i}-${line.text}`} className={`line-${line.who}`}>
                {SPEAKER[line.who] && <strong>{SPEAKER[line.who]}: </strong>}
                {line.text}
              </li>
            ))}
          </ul>
        )}
        {quota !== null && (
          <div>
            <span>Quota {quota}%</span>
            <div className="mock-bar" aria-hidden="true" style={{ '--fill': quota / 100 } as CSSProperties} />
          </div>
        )}
        {budget && (
          <div>
            <span>{budget.label}</span>
            <div className="mock-bar" aria-hidden="true" style={{ '--fill': budget.fill } as CSSProperties} />
          </div>
        )}
        {caches && (
          <ul className="mock-caches">
            {caches.map((cache) => (
              <li key={cache.name}>
                <span>{cache.name}</span>
                <span>{cache.size}</span>
                <div className="mock-bar" aria-hidden="true" style={{ '--fill': cache.fill } as CSSProperties} />
              </li>
            ))}
          </ul>
        )}
        {popup && (
          <div className="mock-popup">
            {popup.lines.map((line, i) => (
              <p key={line}>{i === 0 ? line : <small>{line}</small>}</p>
            ))}
            <div className="mock-row">
              {popup.buttons.map(({ label, target }) => (
                <Mock key={label} pointer={pointer} target={target}>
                  {label}
                </Mock>
              ))}
            </div>
          </div>
        )}
        {slot && (
          <p className="mock-slot">
            <Icon name="save" /> {slot}
          </p>
        )}
        {picker && (
          <p className="mock-slot">
            <Icon name="clock" /> {picker}
          </p>
        )}
        {mode && (
          <div className="mock-row">
            {MODES.map((name) => (
              <Mock key={name} pointer={pointer} target={name === 'Auto' ? 'auto' : undefined} isOn={name === mode}>
                {name}
              </Mock>
            ))}
          </div>
        )}
        {rows && (
          <ul className="mock-plan">
            {rows.map((row) => (
              <li key={row}>{row}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="mock-composer">
        <span className={draft ? undefined : 'mock-hint'}>{draft ?? 'Message the agent'}</span>
        {hasKeepWarmButton && (
          <Mock pointer={pointer} target="keep-warm">
            Keep warm
          </Mock>
        )}
      </div>
      <div className="window-status">
        <StateChip state={status.state} />
        {status.countdown && <span className="mock-countdown">{status.countdown}</span>}
        <span>{status.size}</span>
        {status.note && <span>{status.note}</span>}
      </div>
    </div>
  );
}
