import type { ReactNode } from 'react';
import { KeyAlternatives } from '../components/primitives/KeyCap';
import type { CommandId } from '../input/commands.catalog';
import { gestureKeys, takeKeyChords } from '../input/hints';
import type { Keymap } from '../input/keymap';
import type { TipId } from './tips.catalog';

/** One card: `lit` are the places it may explain, the first that is on the screen; with none there, the card is left out. */
export type GuideCard = { lit: readonly string[]; title: string; text: ReactNode };

/** The commands' first keys, or `null` where one has none: its sentence is left out. */
function keys(keymap: Keymap, ...ids: readonly CommandId[]): ReactNode | null {
  const chords = ids.map((id) => keymap[id]?.[0]).map((gesture) => gesture && gestureKeys(gesture));
  return chords.every((chord) => chord) ? <KeyAlternatives chords={chords as string[][]} /> : null;
}

/** A sentence that names keys, or nothing when one of them has no key. */
const said = (named: ReactNode | null, before: string, after: string): ReactNode =>
  named === null ? null : (
    <>
      {before}
      {/* The full stop stays with its caps. */}
      <span className="whitespace-nowrap">
        {named}
        {after}
      </span>{' '}
    </>
  );

const keysCard = (more = ''): GuideCard => ({
  lit: ['[data-keys-button]'],
  title: 'See the keys any time.',
  text: `Hold Alt or click Keys. Each key shows where it works${more}.`,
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
              {said(take.length ? <KeyAlternatives chords={take} /> : null, '', ' or your pedal.')}
              They always work, now too.
            </>
          ),
        },
        keysCard(', with Back to top'),
      ];
    }
    case 'guide.editing':
      return [
        {
          lit: ['[role="toolbar"][aria-label="Selection"]', '[data-cursor]', '[data-script] [data-k]'],
          title: 'The words you picked.',
          text: <>These keys act on them. Click a word, or hold Shift with the arrows for more.</>,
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
