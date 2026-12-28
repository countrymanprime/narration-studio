import type { ReactNode } from 'react';
import { SECTION_LABEL_CLASS } from '../../primitives/SectionLabel';

/** One titled block of the side panel. */
export function SideSection({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} aria-label={title} className="flex flex-col gap-1.5">
      <h3 className={SIDE_LABEL_CLASS}>{title}</h3>
      {children}
    </section>
  );
}

// The panel's section titles are the design system's section label (#4399).
export const SIDE_LABEL_CLASS = SECTION_LABEL_CLASS;

// The mock's `.brow`: flat, no border.
export const ROW_CLASS = 'flex items-center gap-2';
export const DIM_CLASS = 'text-[var(--text-muted)]';

/** What an empty section of names says while they are not read: the page's Retry is in the top bar. */
export const NAMES_NOT_READ = { reading: 'Reading the names…', failed: 'The names could not be read.' };
/** What a pickup session says of its lines while they are not read, in its list and in the jump menu. */
export const PICKUPS_NOT_READ = { reading: 'Reading the pickups…', failed: 'The pickups could not be read.' };
