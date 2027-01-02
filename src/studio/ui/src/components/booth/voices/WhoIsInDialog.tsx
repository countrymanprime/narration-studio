import { useMemo, useRef, useState } from 'react';
import type { Voice } from '../../engine/voices';
import { pressMadeAt } from '../../primitives/echoGuard';
import { Button } from '../../primitives/Button';
import { Checkbox } from '../../primitives/Checkbox';
import { Dialog } from '../../primitives/Dialog';
import { Field } from '../../primitives/Field';
import { Kbd } from '../../primitives/Kbd';
import { RadioGroup, type RadioOption } from '../../primitives/RadioGroup';
import { SectionLabel } from '../../primitives/SectionLabel';
import { Select } from '../../primitives/Select';
import { SpeakerTag } from '../../primitives/SpeakerTag';
import { CharacterBadge } from './CharacterBadge';
import {
  chordForNewTrack,
  chordText,
  defaultTrackName,
  EVERYONE_ELSE,
  IN_CHAPTER,
  keyName,
  voiceChord,
  voiceName,
  type Cast,
  type WhoCharacter,
} from './whoIsIn';
import { hasVisibleText } from '../../../visibleText';
import { useExitGuard } from '../../../studio/drafts/exitGuard';
import { NARRATOR_OFF_REASON } from '../../../input/hints';

/** What opened the dialog: a number key with no track behind it, or a character with no track (the voice list's row, the side list's +). */
export type WhoAsk =
  | { kind: 'key'; key: number; /** The text typed in the voice search that found nothing: the new track's name. */ name?: string }
  | { kind: 'character'; character: WhoCharacter; choice?: WhoChoice };

export type WhoChoice = 'new' | 'existing' | 'narrator';

/** The longest track name the voice setup keeps (voicetracks.MaxTrackName, in characters). */
const TRACK_NAME_MAX = 120;
/** How long after it opens the dialog takes no Enter as its answer. */
const SETTLE_MS = 400;

export type WhoIsInDialogProps = {
  ask: WhoAsk;
  voices: readonly Voice[];
  /** The folder's Narrator track is marked as not a voice, so the Narrator answer says where to turn it on (#3581). */
  narratorOff?: boolean;
  cast: Cast;
  /** Adds a track named `name` for `characterIds`; resolves true when it was added (the dialog then closes). */
  onAdd: (name: string, characterIds: string[]) => Promise<boolean>;
  /** Puts `characterIds` on the voice `voice` and chooses it; resolves true when it was chosen. */
  onUse: (voice: Voice, characterIds: string[]) => Promise<boolean>;
  /** Records on the Narrator voice this time: chooses it and assigns nothing. */
  onNarrator: (voice: Voice) => void;
  onClose: () => void;
};

const same = (a: string, b: string) =>
  a.split(/\s+/).filter(Boolean).join(' ').toLocaleLowerCase() === b.split(/\s+/).filter(Boolean).join(' ').toLocaleLowerCase();

/** One character to tick: its speaker tag, then the key of the voice that records it or how many lines it speaks here. */
function CharacterRow({ character, ticked, onTick }: { character: WhoCharacter; ticked: boolean; onTick: (ticked: boolean) => void }) {
  return (
    <Checkbox checked={ticked} onChange={onTick} data-character={character.id}>
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-words">
          <SpeakerTag label={character.name} speakerId={character.id} />
        </span>
        <CharacterBadge character={character} />
      </span>
    </Checkbox>
  );
}

/** A capped, scrolling group of characters to tick (frontend-primitives rule 6). */
function CharacterGroup({
  label,
  characters,
  ticked,
  onTick,
}: {
  label: string;
  characters: readonly WhoCharacter[];
  ticked: ReadonlySet<string>;
  onTick: (id: string, ticked: boolean) => void;
}) {
  if (characters.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <SectionLabel>{label}</SectionLabel>
      <div
        role="group"
        aria-label={label}
        className="flex max-h-[11rem] flex-col gap-2 overflow-auto rounded-[var(--radius-button)] border border-[var(--border)] p-2"
      >
        {characters.map((character) => (
          <CharacterRow key={character.id} character={character} ticked={ticked.has(character.id)} onTick={(next) => onTick(character.id, next)} />
        ))}
      </div>
    </div>
  );
}

/**
 * "Who is in Num N?" and "Who records the King of Hearts?" (docs/research/mockups/booth-voices/, #who; docs/prds/booth-voice-tracks.prd.md,
 * phase 5). A number key with no track behind it asks who the new track is for: tick the characters (this chapter's first, then the
 * rest of the book), name it (the one character's name, or Extras) and Add track, which makes it the folder's last child and the next
 * free key. Or put the ticked characters on an existing track, or record on the Narrator this time. A character with no track asks
 * the same three, for that character. Opened only while no take runs: a key during a take stops it first.
 */
export function WhoIsInDialog({ ask, voices, narratorOff = false, cast, onAdd, onUse, onNarrator, onClose }: WhoIsInDialogProps) {
  const narrator = voices.find((voice) => voice.narrator);
  const others = voices.filter((voice) => !voice.narrator);
  const asked = ask.kind === 'character' ? ask.character : undefined;
  const [firstChoice] = useState<WhoChoice>(ask.kind === 'character' ? (ask.choice ?? 'new') : 'new');
  const [choice, setChoice] = useState(firstChoice);
  const [firstTicked] = useState<ReadonlySet<string>>(
    () => new Set(asked ? [asked.id] : ask.kind === 'key' && ask.name?.trim() ? [] : cast.noTrack.map((character) => character.id)),
  );
  const [ticked, setTicked] = useState(firstTicked);
  const everyone = useMemo(() => [...cast.inChapter, ...cast.elsewhere, ...(asked ? [asked] : [])], [cast, asked]);
  const tickedCharacters = everyone.filter((character, at) => ticked.has(character.id) && everyone.findIndex((each) => each.id === character.id) === at);
  // The name follows the ticks until the narrator types one.
  const [firstTyped] = useState<string | null>(ask.kind === 'key' && ask.name?.trim() ? ask.name.trim() : null);
  const [typed, setTyped] = useState(firstTyped);
  const ownName = defaultTrackName(tickedCharacters, voices);
  const name = typed ?? ownName;
  const [firstExisting] = useState(others[0]?.guid ?? '');
  const [existing, setExisting] = useState(firstExisting);
  const [busy, setBusy] = useState(false);

  const changed =
    choice !== firstChoice ||
    existing !== firstExisting ||
    (typed !== null && typed !== (firstTyped ?? ownName)) ||
    ticked.size !== firstTicked.size ||
    [...ticked].some((id) => !firstTicked.has(id));
  const leave = useExitGuard(undefined, changed, 'your choices');

  const nameProblem = !hasVisibleText(name)
    ? 'The new track needs a name.'
    : [...name.trim()].length > TRACK_NAME_MAX
      ? `A track name is at most ${TRACK_NAME_MAX} characters.`
      : voices.some((voice) => same(voice.name, name))
        ? `This chapter already has a track named “${name.trim()}”.`
        : undefined;
  const newChord = chordForNewTrack(voices, name);
  const target = others.find((voice) => voice.guid === existing);
  const blocked = choice === 'new' ? Boolean(nameProblem) : choice === 'existing' ? !target : !narrator;
  const title = asked
    ? `Who records ${asked.name}?`
    : ask.kind === 'key' && ask.key > 9
      ? 'Who is in the new track?'
      : `Who is in ${keyName(String(ask.kind === 'key' ? ask.key : ''))}?`;
  const action = choice === 'new' ? 'Add track' : choice === 'existing' ? 'Use this track' : 'Arm';

  const options: RadioOption<WhoChoice>[] = [
    {
      value: 'new',
      label: (
        <span className="inline-flex flex-wrap items-center gap-2">
          {newChord.length > 0 ? (
            <>
              A new track on <Kbd keys={newChord} />
            </>
          ) : (
            'A new track, with no key'
          )}
        </span>
      ),
    },
    {
      value: 'existing',
      label: 'An existing track',
      disabled: others.length === 0,
      description: others.length === 0 ? 'This chapter has no other track yet.' : undefined,
    },
    {
      value: 'narrator',
      label: (
        <span className="inline-flex flex-wrap items-center gap-2">The Narrator, this time{narrator?.key ? <Kbd keys={[keyName(narrator.key)]} /> : null}</span>
      ),
      disabled: !narrator,
      description: narrator ? undefined : narratorOff ? `${NARRATOR_OFF_REASON}. Turn it on in the Voices card.` : 'This chapter has no track named Narrator.',
    },
  ];

  const openedAt = useRef(Date.now());
  const press = async () => {
    if (busy || blocked) return;
    const ids = tickedCharacters.map((character) => character.id);
    if (choice === 'narrator' && narrator) {
      onNarrator(narrator);
      return;
    }
    setBusy(true);
    try {
      const done = choice === 'new' ? await onAdd(name.trim(), ids) : target ? await onUse(target, ids) : false;
      if (done) onClose();
    } finally {
      setBusy(false);
    }
  };
  const tick = (id: string, next: boolean) =>
    setTicked((now) => {
      const out = new Set(now);
      if (next) out.add(id);
      else out.delete(id);
      return out;
    });

  return (
    <Dialog
      title={title}
      size="form"
      dismissOnOutsidePress={false}
      onClose={busy ? undefined : () => leave(onClose)}
      escapeCloses={!busy}
      actionsAlign="between"
      actions={
        <>
          <Button variant="secondary" disabled={busy} onClick={() => leave(onClose)}>
            Cancel
          </Button>
          <Button pending={busy} disabled={blocked} onClick={() => void press()} data-who-action={choice}>
            {action}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        // A held Enter (the one that picked the character, still down) repeats into the Track name box and would answer a dialog nobody has read: only a fresh press answers.
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.repeat) event.preventDefault();
        }}
        onSubmit={(event) => {
          event.preventDefault();
          // The Enter that picked the character can arrive twice (a double press): the second one is not an answer to a dialog nobody has read yet.
          if (pressMadeAt() - openedAt.current < SETTLE_MS) return;
          void press();
        }}
      >
        <RadioGroup label={asked ? `How to record ${asked.name}` : 'How to record them'} value={choice} onChange={setChoice} options={options} />
        {/* Under the choice it names, so the field that has focus when the dialog opens is in view at every height (ux review). */}
        {choice === 'new' ? <Field label="Track name" value={name} onChange={setTyped} error={nameProblem} autoFocus /> : null}
        {choice === 'existing' && others.length > 0 ? (
          <Select
            label="Track"
            fullWidth
            value={existing}
            onChange={setExisting}
            options={others.map((voice) => ({
              value: voice.guid,
              label: voiceChord(voice).length ? `${chordText(voiceChord(voice))} · ${voiceName(voice)}` : voiceName(voice),
            }))}
          />
        ) : null}
        {!asked && choice !== 'narrator' ? (
          <>
            <CharacterGroup label={IN_CHAPTER} characters={cast.inChapter} ticked={ticked} onTick={tick} />
            <CharacterGroup label={EVERYONE_ELSE} characters={cast.elsewhere} ticked={ticked} onTick={tick} />
          </>
        ) : null}
      </form>
    </Dialog>
  );
}
