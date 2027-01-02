import { Fragment, type ReactNode } from 'react';
import { KeyAlternatives } from '../components/primitives/KeyCap';
import type { CommandId } from '../input/commands.catalog';
import { gestureKeys, takeKeyChords } from '../input/hints';
import type { Keymap } from '../input/keymap';
import type { TipId } from './tips.catalog';

/** One card: `lit` are the places it may explain, the first that is on the screen; with none there, or while `unless` is there, it is left out. */
export type GuideCard = { lit: readonly string[]; unless?: string; title: string; text: ReactNode };

/** The commands' first keys, or `null` where one has none: its sentence is left out. */
function keys(keymap: Keymap, ...ids: readonly CommandId[]): string[][] | null {
  const chords = ids.map((id) => keymap[id]?.[0]).map((gesture) => gesture && gestureKeys(gesture));
  return chords.every((chord) => chord) ? (chords as string[][]) : null;
}

/** A sentence that names keys ("P, E, W or D."), or nothing when there are none to name. The line may wrap between them; `after` stays with the last. */
function said(chords: string[][] | null, before: string, after: string, { goesOn = false } = {}): ReactNode {
  if (!chords?.length) return null;
  const end = chords.length - 1;
  return (
    <>
      {before}
      {chords.map((chord, i) => {
        // A list that `after` goes on with ("… or your pedal") keeps its one "or" for there.
        const or = !goesOn && i === end && i > 0;
        return (
          <Fragment key={chord.join('+')}>
            {i > 0 && !or && ', '}
            {/* The full stop stays with its cap; more words than that wrap as text does. */}
            <span className={i === end && after.length <= 1 ? 'whitespace-nowrap' : undefined}>
              <KeyAlternatives chords={[chord]} leadingOr={or} />
              {i === end && after}
            </span>
          </Fragment>
        );
      })}{' '}
    </>
  );
}

/** Editing's toolbar over the words picked: there only while some are. */
const PICKED_TOOLBAR = '[role="toolbar"][aria-label="Selection"]';

const keysCard = (more = ''): GuideCard => ({
  lit: ['[data-keys-button]'],
  title: 'See the keys any time.',
  text: `Hold Alt or click Keys. Each key shows where it works.${more} This guide is in All shortcuts.`,
});

/** The cards of a page's guide, in the order they are read. The last is the Keys button's. */
export function guideCards(id: TipId, keymap: Keymap): GuideCard[] {
  switch (id) {
    case 'guide.booth': {
      const take = takeKeyChords(keymap);
      return [
        {
          lit: ['[data-booth-text] [data-current]'],
          title: 'Record starts at this word.',
          text: <>Click any word{said(keys(keymap, 'booth.word.prev', 'booth.word.next'), ', or move with ', '.') ?? '.'}</>,
        },
        {
          lit: ['[data-keys-target="record"]'],
          title: 'Record and stop.',
          text: (
            <>
              {said(take, '', ' or your pedal.', { goesOn: true })}
              They always work. Press one now and the take starts.
            </>
          ),
        },
        keysCard(' Back to top is there too.'),
      ];
    }
    case 'guide.editing':
      return [
        {
          lit: [PICKED_TOOLBAR],
          title: 'The words you picked.',
          text: 'The keys act on them. Click a word, or hold Shift with the arrows for more.',
        },
        {
          lit: ['[data-cursor]', '[data-script] [data-k]'],
          unless: PICKED_TOOLBAR,
          title: 'Pick words to work on them.',
          text: 'Click a word, or hold Shift with the arrows for more.',
        },
        {
          lit: ['[aria-label="Playback and selection"]'],
          title: 'Play and step.',
          text: (
            <>
              {said(keys(keymap, 'workspace.play'), '', ' plays.')}
              {said(keys(keymap, 'workspace.word.prev', 'workspace.word.next'), '', ' move one word.')}
            </>
          ),
        },
        keysCard(),
      ];
    case 'guide.proof':
      return [
        {
          lit: ['tr[data-row][aria-current="true"]'],
          title: 'The note you are on.',
          text: (
            <>
              {said(keys(keymap, 'proof.note.prev', 'proof.note.next'), '', ' move between notes.')}
              {said(keys(keymap, 'proof.note.hear'), '', ' plays it.')}
            </>
          ),
        },
        {
          lit: ['[aria-label="Resolution"]'],
          title: 'Decide with one key.',
          text: said(keys(keymap, 'proof.decide.pickup', 'proof.decide.edit', 'proof.decide.waive', 'proof.decide.defer'), '', '.'),
        },
        keysCard(),
      ];
    case 'guide.script':
      return [
        {
          lit: ['[data-keys-current]', '[data-keys-text] p[data-pid]'],
          title: 'Your place in the text.',
          text: 'Select words to mark them, add a note or look them up: drag across them, or hold Shift with the arrows.',
        },
        keysCard(),
      ];
  }
}
