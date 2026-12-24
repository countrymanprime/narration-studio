// What a page shows when the address that sent the narrator to it cannot be acted on (docs/reference/cross-page-handoffs.md): a
// message that says what is wrong and two ways out, in place of a blank page, a crash or a quiet landing somewhere else. It wraps a
// page's route and reads the address with `navigation/address.ts`; the page inside keeps reading its own address as before.

import { creditsKindOfId } from '../credits/creditsEntries';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { readPickupIds } from '../booth/page/boothQuery';
import { CommandScope } from '../../input/router';
import { useCommand } from '../../input/useCommand';
import { addressPagePath, readAddress, type AddressPage, type AddressRead } from '../../navigation/address';
import { useOverlay } from '../../overlay/OverlayProvider';
import { Button } from '../primitives/Button';
import { BoothSkeleton } from '../booth/page/BoothSkeleton';
import { EditingBodySkeleton } from '../editing/page/EditingSkeleton';
import { ProofSkeleton } from '../proof/frame/ProofSkeleton';
import { Heading } from '../primitives/Heading';
import { Panel } from '../primitives/Panel';
import { Skeleton } from '../primitives/Skeleton';
import type { ParagraphIds } from '../../api/contracts/manuscript';
import { useParagraphIds, useReadParagraphIds } from '../../studio/useParagraphIds';

const TITLE: Record<AddressPage, string> = {
  script: 'Script',
  'story-bible': 'Story Bible',
  editing: 'Editing',
  booth: 'Booth',
  proof: 'Proof',
  master: 'Master & QC',
  settings: 'Settings',
};

type Asked = {
  chapter: string;
  paragraph?: string;
  /** The page answers an unlisted credits file with its own panel (the Booth), so the gate does not. */ ownsCreditsPanel?: boolean;
};
type ListedChapter = { id: string };
/** What the lines say: `undefined` while they are being read, `null` when they could not be. */
type Lines = ParagraphIds | null | undefined;

/** The chapter (and the line in it) an address asks for, if it asks for ones the manuscript must have. */
function askedOf(read: AddressRead): Asked | undefined {
  if (read.kind !== 'address') return undefined;
  const address = read.address;
  if (address.page === 'editing' || address.page === 'proof') return address.chapter === undefined ? undefined : { chapter: address.chapter };
  if (address.page === 'booth' && address.target && 'chapter' in address.target) {
    return { chapter: address.target.chapter, paragraph: address.target.from?.paragraphId, ownsCreditsPanel: true };
  }
  return undefined;
}

/** What of an asked place the manuscript lacks: the chapter, or a line the chapter does not have. `pending`: the line cannot be answered yet. */
function missingFrom(asked: Asked | undefined, chapters: readonly ListedChapter[] | null, lines: Lines): 'chapter' | 'line' | 'pending' | undefined {
  if (asked === undefined || chapters === null) return undefined;
  const chapter = chapters.find((item) => item.id === asked.chapter);
  // A credits file the library has no template for is not in the list; the Booth answers that with its own "not set up" panel, so the gate lets it through there only.
  if (!chapter) return asked.ownsCreditsPanel && creditsKindOfId(asked.chapter) ? undefined : 'chapter';
  if (asked.paragraph === undefined || lines === null) return undefined;
  if (lines === undefined) return 'pending';
  return (lines[chapter.id] ?? []).some((row) => row.id === asked.paragraph) ? undefined : 'line';
}

type Check = { state: 'ok' | 'checking' } | { state: 'missing'; what: 'chapter' | 'line' };

/**
 * Whether the chapter and line an address names are in the manuscript. A place the list lacks may only be new: the list is read
 * again once before the address is called stale. `chapters` is null when it cannot be checked (no manuscript, or not read yet), and
 * the page then decides; a failed re-read is the same, because "the host did not answer" is not "the chapter is gone".
 */
function useChapterCheck(
  asked: Asked | undefined,
  chapters: readonly ListedChapter[] | null,
  reload: () => Promise<void>,
  /** The page is on screen now: a line that cannot be answered yet does not take it away (the Booth writes a line into its own address, and unmounting it ends what it holds). */
  onScreen: boolean,
): Check {
  // Only an address that names a line reads the lines: the chapter list carries none (#3811).
  const { upToDate, error } = useParagraphIds(asked?.paragraph !== undefined);
  const readIds = useReadParagraphIds();
  const lines: Lines = upToDate ?? (error ? null : undefined);
  const key = asked === undefined ? '' : `${asked.chapter}\u0000${asked.paragraph ?? ''}`;
  const [reread, setReread] = useState<{ key: string; failed: boolean } | null>(null);
  const found = missingFrom(asked, chapters, lines);
  const missing = found === 'pending' ? undefined : found;
  useEffect(() => {
    if (missing === undefined) return;
    let live = true;
    Promise.all([reload(), missing === 'line' ? readIds(true) : undefined]).then(
      () => live && setReread({ key, failed: false }),
      () => live && setReread({ key, failed: true }),
    );
    return () => {
      live = false;
      setReread(null);
    };
    // The list changing while a re-read is out does not start another: `missing` is what decides, and `key` is what is re-read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, missing === undefined]);
  if (found === 'pending') return { state: onScreen ? 'ok' : 'checking' };
  if (missing === undefined) return { state: 'ok' };
  if (reread?.key !== key) return { state: 'checking' };
  return reread.failed ? { state: 'ok' } : { state: 'missing', what: missing };
}

export function AddressGate({
  page,
  chapterParam,
  chapters,
  reloadChapters,
  held = false,
  children,
}: {
  page: AddressPage;
  /**
   * The page is holding something the narrator has not let go of (the Booth, while a take records or its end is not confirmed): an address it cannot act on does not
   * replace it. A chapter the list lacks goes to the page, which asks as it does for any chapter; a malformed address is said in a message, put back and ignored (#3555 item 4).
   */
  held?: boolean;
  /** The `:chapterId` the route matched, for Editing. */
  chapterParam?: string;
  chapters: readonly ListedChapter[] | null;
  reloadChapters: () => Promise<void>;
  children: ReactNode;
}) {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const read = useMemo(() => readAddress(page, { search, hash, param: chapterParam }), [page, search, hash, chapterParam]);
  // The page this gate last drew its children for; null while it draws something else.
  const [onScreen, setOnScreen] = useState<AddressPage | null>(null);
  const check = useChapterCheck(askedOf(read), chapters, reloadChapters, onScreen === page);
  const overlay = useOverlay();
  const keep = held && page === 'booth' && (read.kind === 'bad' || check.state !== 'ok');
  const reason = read.kind === 'bad' ? read.message : '';
  // The last address the page was shown at: an ignored link is put back to it, so the take's end does not turn the ignored address into the "could not be opened" card, and a
  // second identical link is answered like the first.
  const shown = useRef<string | null>(null);
  if (!keep && read.kind === 'address') shown.current = `${pathname}${search}${hash}`;
  // A malformed address is said here and put back, whatever it half names: the Booth does not act on it either. A well-formed one that names a chapter the manuscript lacks is
  // the Booth's to ask about, as for any chapter.
  const ignored = keep && read.kind === 'bad' ? `${search}${hash}` : null;
  useEffect(() => {
    if (ignored === null) return;
    overlay.toast(`${reason} The Booth stays as it is.`);
    navigate(shown.current ?? pathname, { replace: true });
    // `ignored` is the address being ignored; the rest is read as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ignored, overlay, reason]);
  const drawsPage = keep || (read.kind !== 'bad' && check.state === 'ok');
  if (onScreen !== (drawsPage ? page : null)) setOnScreen(drawsPage ? page : null);
  if (keep) return <>{children}</>;
  if (read.kind === 'bad') return <BadAddress page={page} message={read.message} />;
  if (check.state === 'checking') return <CheckingLink page={page} />;
  if (check.state === 'missing') {
    const what = check.what === 'chapter' ? 'a chapter that is not in this manuscript' : 'a line that is not in that chapter';
    return <BadAddress page={page} message={`This ${TITLE[page]} link points to ${what}. It may have been removed or changed since the link was made.`} />;
  }
  return <>{children}</>;
}

const CHECKING = { label: 'Checking this link', status: 'Checking this link…' } as const;

/**
 * What stands in for the page while the chapter list is read once more: the page's own title and its loaded frame as blocks (Proof's two
 * columns, the Booth's top bar and reading column, Editing's header and script), with the one polite sentence "Checking this link…".
 */
function CheckingLink({ page }: { page: AddressPage }) {
  if (page === 'proof') return <ProofSkeleton {...CHECKING} />;
  if (page === 'booth') return <CheckingBooth />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3 pb-2">
        <Heading title={TITLE[page]} />
        <Skeleton className="h-8 w-56 max-w-full" />
      </header>
      <EditingBodySkeleton {...CHECKING} />
    </div>
  );
}

/** The Booth fills the window, so a link that is only being checked shows its title and a way out in its top bar, and Escape leaves as it does from a bad link. */
function CheckingBooth() {
  const navigate = useNavigate();
  return (
    <CommandScope kind="booth">
      <LeaveBoothOnEscape />
      <BoothSkeleton
        {...CHECKING}
        title={<Heading title={TITLE.booth} />}
        exit={
          <Button variant="secondary" onClick={() => navigate('/', { replace: true })}>
            Go to Production
          </Button>
        }
      />
    </CommandScope>
  );
}

/**
 * The Booth fills the window, so its bad-address screen has no sidebar to leave by: Escape leaves it as it leaves a working Booth.
 * A link that still names pickups (`?pickups=`) opened a pickup session, which returns to Pickups; any other link returns to Script.
 * The link is all a bad address has: the page the narrator came from is not kept, so a pickup session is told by its own query.
 */
function LeaveBoothOnEscape() {
  const navigate = useNavigate();
  const { search } = useLocation();
  useCommand('booth.exit', () => {
    const session = readPickupIds(new URLSearchParams(search)).length > 0;
    navigate(session ? '/pickups' : addressPagePath('script'), { replace: true });
  });
  return null;
}

function BadAddress({ page, message }: { page: AddressPage; message: string }) {
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      {page === 'booth' && (
        <CommandScope kind="booth">
          <LeaveBoothOnEscape />
        </CommandScope>
      )}
      <Heading title={TITLE[page]} />
      <Panel title="This link could not be opened">
        <p role="alert" className="text-sm" style={{ color: 'var(--text-muted)' }}>
          {message}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => navigate(addressPagePath(page), { replace: true })}>
            Open {TITLE[page]}
          </Button>
          <Button variant="secondary" onClick={() => navigate('/', { replace: true })}>
            Go to Production
          </Button>
        </div>
      </Panel>
    </div>
  );
}
