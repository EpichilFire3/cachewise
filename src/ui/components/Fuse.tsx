import type { CSSProperties, ReactNode } from 'react';
import { Tip } from './Tip';

/** The thin line that burns down to a moment, with its words and their working beside it; `children` stand after the words. */
export function Fuse({ share, text, working, children }: { share: number; text: string; working: string; children?: ReactNode }) {
  return (
    <div className="fuse-row">
      <div className="fuse" aria-hidden="true" style={{ '--share': share } as CSSProperties} />
      <div>
        <Tip tip={working}>{text}</Tip>
        {children}
      </div>
    </div>
  );
}
