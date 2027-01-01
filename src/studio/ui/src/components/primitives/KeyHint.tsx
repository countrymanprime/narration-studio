import { Kbd, type KbdSize } from './Kbd';
import { KeyAlternatives, KeyChord, glyphOf, keyName } from './KeyCap';

// A key cap with its action spelled out beside it (mock 03's command bar): the cap, 10 px, then the action in Plex Sans,
// muted. A chord of text keys is the `Kbd` of docs/design/design-system.md; a chord with a glyph key (arrows, Enter, Tab, Backspace, Space,
// right-click) draws it through `KeyCap` and is one image named by every key. `spokenLabel` overrides that name
// for a symbol key whose glyph alone would read as a stray character.
export function KeyHint({
  keys,
  also,
  action,
  spokenLabel,
  size = 'sm',
  className = '',
  id,
  column = false,
  strong = false,
}: {
  /** For `aria-describedby`: a control that a key works on names this line as its description. */
  id?: string;
  keys: string[];
  // The other ways to the same action, each drawn behind "or" (the Booth's take keys: Space, Enter, a pedal's key).
  also?: string[][];
  // The visible label naming what the key does (mock 03: "Play", "Record", ...).
  action: string;
  // Overrides the cap's own spoken name; see `Kbd`'s `label`.
  spokenLabel?: string;
  size?: KbdSize;
  className?: string;
  /** The words in the full text colour, for a label that stands over a page's own text (#5144). */
  strong?: boolean;
  /** One of several lines that line up: the caps and the words are two cells of the caller's two-column grid, so every line's words start at the same place. */
  column?: boolean;
}) {
  const hasAlternatives = !!also && also.length > 0;
  const hasGlyph = keys.some((key) => glyphOf(key));
  const caps = (
    <>
      {hasGlyph ? (
        <span role="img" aria-label={spokenLabel ?? keys.map(keyName).join(' + ')}>
          <KeyChord keys={keys} size={size} />
        </span>
      ) : (
        <Kbd keys={keys} label={spokenLabel} size={size} />
      )}
      {hasAlternatives && <KeyAlternatives chords={also} leadingOr size={size} />}
    </>
  );
  const words = "font-['IBM_Plex_Sans',ui-sans-serif,sans-serif] text-[0.8125rem] " + (strong ? 'text-[var(--text)]' : 'text-[var(--text-muted)]');
  if (column)
    return (
      <span id={id} className={`contents ${className}`}>
        {/* Several bindings wrap between chords, under each other, and never push the words away. */}
        <span className={`flex flex-wrap items-center gap-y-1 justify-self-start leading-none ${words}`}>{caps}</span>
        <span className={words}>{action}</span>
      </span>
    );
  return (
    // With alternatives the "or" carries its own 6 px each side, so the row adds no gap before it (the question's and the strip's "or" then space alike); the action keeps its 10 px.
    <span id={id} className={`inline-flex flex-wrap items-center gap-y-1 ${hasAlternatives ? '' : 'gap-x-[0.625rem]'} ${className}`}>
      {caps}
      <span className={`${words} ${hasAlternatives ? 'ml-[0.625rem]' : ''}`}>{action}</span>
    </span>
  );
}
