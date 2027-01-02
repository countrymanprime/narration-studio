import { createContext, useContext, useRef, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useToastClearance } from '../../hooks/useToastClearance';
import { KeyAlternatives, KeyChord } from './KeyCap';

// The app shell's page footer (#2251 item 35): full width along the bottom of the main column, like the header, outside the page's
// scrolling content and its cards. The shell provides the element; a `KeyHints` under it is drawn there, and one with no shell around it
// (a story, a test of one page) is drawn where it stands.
const PageFooterContext = createContext<HTMLElement | null>(null);
export const PageFooterProvider = PageFooterContext.Provider;

/** One hint: the keys, then what they do. Keys are named as `KeyCap` knows them ("↑", "Esc", "Right-click", "Space"). */
export interface KeyHintItem {
  keys: string[];
  /** The other ways to the same action (the Booth's Record / stop is also Enter and the numpad's Enter): drawn after the keys, each behind "or". */
  also?: string[][];
  label: string;
  id?: string;
  /** The keys do nothing in the page's present state (the Booth's voice keys in a cold read): its words are struck through (a lowered opacity fails the contrast rule), still listed. */
  off?: boolean;
  /** Why it does nothing now: the hint's tooltip and what a screen reader adds after it. */
  offReason?: string;
  /** For a page that shows its keys where they act (#5144, `KeysLayer`), not in a strip: where this label goes. */
  place?: 'line' | 'top' | 'bottom' | 'button' | 'beside' | 'keys';
  /** A label in two lines, the keys above the words, for a button among close neighbours. */
  stacked?: boolean;
  /** Labels of one group take a fixed two-row pattern over their buttons; `actions` are all at `target` or all at `fallback`. */
  group?: 'actions' | 'words';
  /** A label about several controls at once (the two chapter arrows): it points between all that `target` finds. */
  span?: boolean;
  /** Where the label goes when `target` has no room for its whole group. */
  fallback?: string;
  /** On such a page, the button this key presses, as a selector: the label stands over it while it is on screen. */
  target?: string;
  /** The hint is listed first, in the document and on the screen, so it keeps the first row when the strip wraps (the Booth's Exit). */
  pin?: boolean;
  /**
   * What stands in this hint's place while the keyboard is on a control of that kind (its `data-key-strip`), whose own keys these are (#4833):
   * other keys and words, or `null` for nothing. A hint with no `keys` of its own is drawn only while something stands in its place.
   */
  held?: Partial<Record<KeyStrip, { keys: string[]; label: string } | null>>;
}

/** A control that takes keys the strip otherwise gives to the page: Proof's window, one of its handles, Editing's waveform, a handle of its range. */
export type KeyStrip = 'window' | 'window-edge' | 'waveform' | 'range-edge';

const onFocusMove = (changed: () => void) => {
  document.addEventListener('focusin', changed);
  document.addEventListener('focusout', changed);
  return () => {
    document.removeEventListener('focusin', changed);
    document.removeEventListener('focusout', changed);
  };
};
const keyStrip = () => document.activeElement?.getAttribute('data-key-strip') as KeyStrip | null | undefined;

/** The hint as it reads now: itself, or what stands in its place for the control that has the keyboard. */
function asHeld(hint: KeyHintItem, strip: KeyStrip | null | undefined): KeyHintItem[] {
  const held = strip ? hint.held?.[strip] : undefined;
  if (held === null) return [];
  // Where its words change, it is no longer about the button it names.
  if (held) return [{ label: held.label, keys: held.keys, id: hint.id, ...(hint.place ? { place: 'bottom' as const } : {}) }];
  return hint.keys.length > 0 ? [hint] : [];
}

// The standard footer of key reminders (rule 3): a row of small hints along the bottom of the page, in the shell's page
// footer, outside the content, so the page itself stays quiet. It starts at the left like the page's own text, so a hint that wraps
// starts the next line there too rather than leaving a centred orphan (alignment audit cause M). It has a tone of its own, a touch raised from the page, and a line
// above it. The list is data only: the page decides what to remind, `KeyChord` decides how a key is drawn.
// No bar to keep clear of: a KeyHints drawn where it stands is inside a footer that keeps toasts clear itself (the Booth's).
// Below 860 px, where the rail gives way to the drawer, the window is a touch width: a bar of keys there covers two rows of the page for keys
// nobody is pressing, so the shell's footer is not drawn (alignment audit R3PF-17). A KeyHints drawn where it stands is its page's to place.
const SHELL_FOOTER = 'max-[860px]:hidden';
const NOT_IN_SHELL: RefObject<HTMLElement | null> = { current: null };

/** The hints as they read for the control that has the keyboard now (`KeyHintItem.held`), drawn again when it moves. */
export function useHeldHints(hints: readonly KeyHintItem[]): KeyHintItem[] {
  const strip = useSyncExternalStore(onFocusMove, keyStrip, () => null);
  return hints.flatMap((hint) => asHeld(hint, strip));
}

export function KeyHints({ hints, id, children }: { hints: KeyHintItem[]; id?: string; children?: ReactNode }) {
  const footer = useContext(PageFooterContext);
  const ref = useRef<HTMLDivElement>(null);
  // In the shell's page footer it is a bar along the bottom of the window; the registration tells what is fixed over its edge (alignment audit XED-25).
  useToastClearance(footer ? ref : NOT_IN_SHELL);
  const now = useHeldHints(hints);
  const bar = (
    <div
      ref={ref}
      id={id}
      role="note"
      aria-label="Keyboard shortcuts"
      className={`${footer ? SHELL_FOOTER : ''} flex flex-wrap items-center justify-start gap-x-4 gap-y-1 border-t border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_5%,var(--bg))] px-4 py-2 font-['IBM_Plex_Sans',ui-sans-serif,sans-serif] text-xs leading-snug text-[var(--text-muted)]`}
    >
      {[...now.filter((hint) => hint.pin), ...now.filter((hint) => !hint.pin)].map((hint) => (
        <span
          key={hint.label}
          id={hint.id}
          data-off={hint.off ? '' : undefined}
          title={hint.off ? hint.offReason : undefined}
          className="inline-flex items-center gap-1 whitespace-nowrap"
        >
          {/* The keys and their alternatives are one group with no gap of its own: `KeyAlternatives` spaces its "or" (the row's gap is between the group and the label). */}
          <span className="inline-flex items-center">
            <KeyChord keys={hint.keys} />
            {hint.also && hint.also.length > 0 && (
              // Under 89 rem wide the other keys give way (the strip keeps the one row it has always had at 1280: `booth-mode-switch.spec.ts`; a row more takes the side panel's room, `tiny-window-overflow.spec.ts`); the first key and every key in the shortcut sheet stay.
              <span className="[@media(max-width:89rem)]:hidden">
                <KeyAlternatives chords={hint.also} leadingOr />
              </span>
            )}
          </span>
          {/* Only the words are struck, so the caps stay readable ("Num -" would otherwise lose its glyph under the line); a plain hint keeps its label as bare text, as before. */}
          {hint.off ? <span className="line-through decoration-1">{hint.label}</span> : hint.label}
          {hint.off && hint.offReason ? <span className="sr-only"> ({hint.offReason})</span> : null}
        </span>
      ))}
      {children}
    </div>
  );
  return footer ? createPortal(bar, footer) : bar;
}
