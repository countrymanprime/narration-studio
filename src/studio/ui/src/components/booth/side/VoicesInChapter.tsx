import { useState } from 'react';
import type { VoiceSample } from '../../../api/contracts/voiceSamples';
import { Button } from '../../primitives/Button';
import { Icon } from '../../primitives/Icon';
import { IconButton } from '../../primitives/IconButton';
import { KindChip } from '../../primitives/KindChip';
import { Kbd } from '../../primitives/Kbd';
import { ProgressBar } from '../../primitives/ProgressBar';
import { StatusBadge } from '../../primitives/StatusBadge';
import { sampleLength, clipProblem } from '../../storybible/voicesamples/voiceSampleModel';
import { useBoothSamplesContext } from '../samples/BoothSamplesContext';
import type { BoothSamples } from '../samples/useBoothSamples';
import type { ChapterVoice } from './nearby';
import { chordText, IN_CHAPTER, voiceChord } from '../voices/whoIsIn';
import type { VoiceKeys } from './sections';
import type { NotRead } from '../page/useBoothStoryBible';
import { DIM_CLASS, NAMES_NOT_READ, ROW_CLASS, SideSection } from './SideSection';
import { plural } from '../../../plural';

/** What a voice with no sample says: where to make one. */
export const NO_SAMPLE_NOTE = 'No voice sample yet. Mark one in Editing.';

/** The speakers in and around the current phrase, each with the Story Bible's note on how they talk and, when the project has voice samples, how to hear them. */
export function VoicesInChapter({ voices, voiceKeys, notRead }: { voices: readonly ChapterVoice[]; voiceKeys?: VoiceKeys; notRead?: NotRead }) {
  const samples = useBoothSamplesContext();
  return (
    <SideSection title={IN_CHAPTER}>
      {samples?.cantTell ? <CantTell samples={samples} /> : null}
      {samples?.listeningPaused ? (
        <p role="status" className="m-0 flex flex-wrap items-center gap-2" data-listening-paused>
          <StatusBadge tone="neutral" label="Listening paused while a voice sample plays" />
        </p>
      ) : null}
      {samples?.readProblem ? (
        <p role="alert" className="m-0" style={{ color: 'var(--danger-text)' }}>
          {`Couldn't read the voice samples. ${samples.readProblem}`}
        </p>
      ) : null}
      {voices.length ? (
        voices.map((voice) => (
          <div className={`${ROW_CLASS} flex-col items-stretch`} key={voice.id}>
            <VoiceRow voice={voice} samples={samples} voiceKeys={voiceKeys} />
          </div>
        ))
      ) : (
        <div className={DIM_CLASS}>{notRead ? NAMES_NOT_READ[notRead] : 'No one is named in this chapter yet.'}</div>
      )}
    </SideSection>
  );
}

/** The DAW has gone quiet: the Booth cannot tell whether a take is recording, says so, and offers a fresh read. */
function CantTell({ samples }: { samples: BoothSamples }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[var(--text-muted)]" data-cant-tell>
      <span>{samples.refusal}</span>
      <Button variant="link" onClick={samples.checkAgain}>
        Check again
      </Button>
    </div>
  );
}

/** In a folder chapter, the row's first column: the key of the voice that records the character, or a press to add a track for a speaker with none. */
function VoiceKey({ voice, voiceKeys }: { voice: ChapterVoice; voiceKeys: VoiceKeys }) {
  const key = voiceKeys.keyOf(voice.id);
  if (key) return <Kbd keys={voiceChord({ key })} />;
  const chord = voiceKeys.chordOf?.(voice.id);
  // Shift and the digit alone ("Shift + 1") keep the cap inside the column; the name a screen reader hears is the whole chord.
  // A voice past nineteen has no key: said plainly, not left looking like a character with no track.
  if (key === '' && !chord?.length) return <span className="text-xs text-[var(--text-muted)]">No key</span>;
  if (chord?.length) return <Kbd keys={chord.map((cap) => cap.replace(/^Num /, ''))} label={chordText(chord)} />;
  if (key !== undefined || !voiceKeys.speaks(voice.id)) return null;
  return (
    <IconButton action="add" size="sm" label={`Add a track for ${voice.name}`} disabledReason={voiceKeys.addWhy} onClick={() => voiceKeys.add(voice.id)} />
  );
}

function VoiceRow({ voice, samples, voiceKeys }: { voice: ChapterVoice; samples: BoothSamples | null; voiceKeys?: VoiceKeys }) {
  const [open, setOpen] = useState(false);
  const mine = samples?.loaded ? samples.samplesOf(voice.name) : [];
  const primary = samples?.primaryOf(voice.name);
  const playing = Boolean(primary && samples && samples.statusOf(primary.id) !== 'idle');
  return (
    <>
      <div className="flex items-center gap-2">
        {voiceKeys ? (
          <span className="inline-flex min-w-14 flex-none" data-voice-key>
            <VoiceKey voice={voice} voiceKeys={voiceKeys} />
          </span>
        ) : null}
        {/* A long name ends in an ellipsis, so the play button stays in the panel. */}
        <span className="flex max-w-[45%] min-w-0 flex-col gap-0.5">
          {voice.aliases.map((alias) => (
            <span className="w-fit max-w-full" key={alias} data-speaker={alias}>
              <KindChip
                kind="speaker"
                label={
                  <span className="min-w-0 truncate" title={alias}>
                    {alias}
                  </span>
                }
                colour={voice.colour}
              />
            </span>
          ))}
        </span>
        <span className="min-w-0 flex-1">{voice.voice || 'No voice note yet'}</span>
        {samples && primary ? (
          <IconButton
            size="sm"
            label={playing ? `Stop voice sample for ${voice.name}` : `Play primary voice sample for ${voice.name}`}
            aria-pressed={playing}
            disabledReason={playing ? undefined : samples.refusal}
            // Dimmed, not mute: a press says why, as the play does (#4511).
            onGatedPress={() => samples.play(primary, voice.name)}
            onClick={() => (playing ? samples.stop() : samples.play(primary, voice.name))}
          >
            <Icon name={playing ? 'stop' : 'play'} />
          </IconButton>
        ) : (
          // The mock draws the clip button on every voice; with no sample it is off and says where to make one.
          <IconButton
            action="hear"
            size="sm"
            disabledReason={samples?.refusal ?? NO_SAMPLE_NOTE}
            onGatedPress={() => samples?.say(samples.refusal ?? NO_SAMPLE_NOTE)}
          />
        )}
      </div>
      {mine.length > 0 ? (
        // As wide as the sample rows it opens, with a caret that says it opens them (alignment audit XBO-26).
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-between"
          aria-expanded={open}
          aria-controls={`voice-samples-${voice.id}`}
          onClick={() => setOpen((now) => !now)}
        >
          {plural(mine.length, 'sample')}
          <span aria-hidden="true">{open ? '▴' : '▾'}</span>
        </Button>
      ) : null}
      {playing && primary && samples ? (
        <ProgressBar
          label={`Voice sample for ${voice.name}`}
          value={Math.round(samples.progressOf(primary.id) * 100)}
          size="thin"
          valueText={`${Math.round(samples.progressOf(primary.id) * 100)}% played`}
        />
      ) : null}
      {open && samples && mine.length > 0 ? (
        <ul id={`voice-samples-${voice.id}`} className="m-0 flex list-none flex-col gap-1 p-0" aria-label={`Voice samples of ${voice.name}`}>
          {mine.map((sample) => (
            <li key={sample.id}>
              <SampleButton sample={sample} voice={voice} samples={samples} />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** One listed sample: its label and length, a star on the primary, and a press plays it (or stops it while it plays). */
function SampleButton({ sample, voice, samples }: { sample: VoiceSample; voice: ChapterVoice; samples: BoothSamples }) {
  const problem = clipProblem(sample);
  const active = samples.statusOf(sample.id) !== 'idle';
  const name = sample.label.trim() === '' ? voice.name : sample.label;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="w-full justify-start"
      aria-pressed={active}
      aria-label={`${active ? 'Stop' : 'Play'} voice sample: ${name}, ${sampleLength(sample.durationMs)}${problem ? `. ${problem.sentence}` : ''}`}
      aria-disabled={problem && !active ? true : undefined}
      onClick={() => {
        if (active) samples.stop();
        else if (!problem) samples.play(sample, voice.name);
      }}
    >
      {sample.primary ? '★ ' : ''}
      {name} · {sampleLength(sample.durationMs)}
      {problem ? ` · ${problem.badge}` : ''}
    </Button>
  );
}
