import { GUIDE_SECTIONS, guideHeadingId, type GuideSection } from '../lib/route';

/** A Guide section's title, which the section's jump link moves focus to. */
export function GuideHeading({ section }: { section: GuideSection }) {
  return (
    <h2 id={guideHeadingId(section)} tabIndex={-1}>
      {GUIDE_SECTIONS.find((s) => s.id === section)?.label}
    </h2>
  );
}
