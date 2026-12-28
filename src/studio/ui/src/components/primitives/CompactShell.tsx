import type { ReactNode } from 'react';
import { Heading } from './Heading';

// The narrow companion-panel layout (the DAW companion mock): a header naming
// the panel, its live status and the one action back to the full app, above a stack of sections. Narrow (320-480 px),
// always-on-top and the window itself are the host's; this primitive only lays out what goes inside it, and
// is judged at the atlas's narrow (390 px) viewport. Unlike `FocusShell`'s four regions, the companion mock keeps only
// a header and a body: there is no rail or command bar to drop separately, since the toolbar and hotkeys the mock shows
// are sections the caller stacks like any other.
export function CompactShell({
  title,
  subtitle,
  status,
  action,
  children,
}: {
  title: string;
  /** One muted line under the title, cut off rather than wrapped (the open book's name). The header keeps its height. */
  subtitle?: string;
  status?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex size-full max-w-[30rem] min-w-[20rem] flex-col bg-[var(--bg)] text-[var(--text)]">
      {/* 45 px (mock 07): `min-h` rather than a fixed `h` so a title long enough to wrap (LongTitleWraps) still grows the header instead of clipping it. */}
      {/* With a subtitle the vertical padding moves to the two sides, so the header stays within 50 px. */}
      <header
        className={`flex min-h-[2.8125rem] flex-none flex-wrap items-center justify-between gap-x-2 border-b border-[var(--border)] bg-[var(--surface)] px-[0.85rem] ${subtitle ? 'py-0' : 'gap-y-2 py-[0.4rem]'}`}
      >
        {/* It grows to the action, so the subtitle has all the room beside it; on a row of its own it has the whole row. */}
        <div className={`flex min-w-0 grow flex-col ${subtitle ? 'py-0.5' : ''}`}>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {/* A title with no break opportunity (a long path-like name) wraps anywhere in its own box, never pushing the header sideways. */}
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <Heading title={title} />
            </div>
            {status}
          </div>
          {/* w-0 min-w-full: the line takes the width there is and adds none, so a long one never pushes the action to a second row. */}
          {subtitle ? (
            <p className="w-0 min-w-full truncate text-[0.75rem] leading-[1.15] text-[var(--text-muted)]" title={subtitle}>
              {subtitle}
            </p>
          ) : null}
        </div>
        {action ? <div className={subtitle ? 'py-[0.4rem]' : 'contents'}>{action}</div> : null}
      </header>
      <main className="min-h-0 flex-1 space-y-3 overflow-y-auto p-[0.85rem]">{children}</main>
    </div>
  );
}
