import type { CSSProperties, ReactNode } from 'react';

/** The thin line that burns down to a moment, with its words beside it; `children` stand after the words. */
export function Fuse({ share, text, children }: { share: number; text: ReactNode; children?: ReactNode }) {
  return (
    <div className="fuse-row">
      <div className="fuse" aria-hidden="true" style={{ '--share': share } as CSSProperties} />
      <div>
        {text}
        {children}
      </div>
    </div>
  );
}
