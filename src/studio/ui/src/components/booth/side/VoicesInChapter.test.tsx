// @vitest-environment jsdom
// The state matrix (definition of done, rule 3) for "In this chapter" with voice samples, written with the change. The control is each voice's play
// control, its count and its list of samples. What the samples are and how they play is samples/useBoothSamples.test.tsx; here they are a stand-in.
//
//   no samples provided (a story, a test)  'without the page\'s samples the section is as it was'
//   empty                                  'a voice with no sample says where to make one and has no play control'
//   one, many                              'a voice with samples shows its count, plays the primary, and lists every sample on press'
//   huge                                   not tested: a character has at most 20 samples; the list scrolls with the panel
//   loading                                'before the list is read nothing is said about samples'
//   refused (recording)                    'the play controls are off with the refusal as their reason'
//   refused (cannot tell)                  'when the DAW cannot be heard nothing is added to the section: the play controls are off with the reason' (the toast with Check again is samples/useBoothSamples.test.tsx)
//   failed (the read)                      'a list that was never read draws no line: a voice says the samples were not read, not that there are none'
//   stale (changed clip)                   'a sample whose clip is missing is listed with why, and a press does nothing'
//   playing                                'the voice that is playing shows Stop and its progress'
//   listening paused                       'says listening is paused while a sample plays'
//   long, RTL, emoji                       'a name in any script labels its controls as given'
//   rapid double-fire                      'pressing a listed sample twice hands the page two presses (it restarts one sample)'
//   leave mid-action / reload              not tested: the section keeps only whether its list is open
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VoiceSample } from '../../../api/contracts/voiceSamples';
import { BoothSamplesProvider } from '../samples/BoothSamplesContext';
import type { BoothSamples } from '../samples/useBoothSamples';
import { NO_SAMPLE_NOTE, VoicesInChapter } from './VoicesInChapter';

afterEach(cleanup);

const sample = (id: string, over: Partial<VoiceSample> = {}): VoiceSample => ({
  id,
  characterId: 'queen',
  label: 'Furious, to the court',
  note: '',
  primary: true,
  createdAt: '2026-10-18T09:30:00Z',
  durationMs: 7400,
  bytes: 1000,
  clipState: 'ok',
  source: { chapterId: 'chapter-1', chapterTitle: 'Chapter 1', text: 'Off with his head', startKey: 'p-1:0', endKey: 'p-1:3', state: 'ok' },
  ...over,
});
const QUEEN = [
  sample('q1'),
  sample('q2', { primary: false, label: 'Sulking', durationMs: 12_000 }),
  sample('q3', { primary: false, label: 'Laughing', durationMs: 3200, clipState: 'missing' }),
];
const BY_NAME: Record<string, VoiceSample[]> = { 'The Queen of Hearts': QUEEN };

const VOICES = [
  { id: 'queen', name: 'The Queen of Hearts', voice: 'Shrill, impatient.', aliases: ['Queen'] },
  { id: 'king', name: 'The King of Hearts', voice: '', aliases: ['King'] },
];

function stand(over: Partial<BoothSamples> = {}): BoothSamples {
  return {
    loaded: true,
    unread: false,
    again: { shown: false, busy: false, run: vi.fn() },
    inChapter: new Set(),
    samplesOf: (name) => BY_NAME[name] ?? [],
    primaryOf: (name) => BY_NAME[name]?.find((s) => s.primary),
    refusal: undefined,
    play: vi.fn(),
    playPrimary: vi.fn(),
    toggleSpeaker: vi.fn(),
    stop: vi.fn(),
    activeId: null,
    statusOf: () => 'idle',
    progressOf: () => 0,
    announcement: '',
    listeningPaused: false,
    say: vi.fn(),
    ...over,
  };
}

function setup(samples: BoothSamples | null = stand(), voices = VOICES) {
  render(samples ? <BoothSamplesProvider value={samples}>{<VoicesInChapter voices={voices} />}</BoothSamplesProvider> : <VoicesInChapter voices={voices} />);
  return samples;
}

describe('In this chapter, with voice samples', () => {
  it("without the page's samples the section is as it was", () => {
    setup(null);
    expect(screen.getByText('Shrill, impatient.')).toBeTruthy();
    expect(screen.queryByText(NO_SAMPLE_NOTE)).toBeNull();
    // The reference-clip button is on every voice, off, with the reason as its hint.
    expect(screen.getAllByRole('button', { name: 'Hear the reference clip' }).every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
  });

  it('a voice with no sample keeps the reference-clip button, off, and has no play control', () => {
    setup();
    const king = screen.getByText('King').closest('div[class*="flex-col"]') as HTMLElement;
    const hear = within(king).getByRole('button', { name: 'Hear the reference clip' });
    expect(hear.getAttribute('aria-disabled')).toBe('true');
    expect(within(king).queryByRole('button', { name: /Play primary/ })).toBeNull();
  });

  it('a voice with samples shows its count, plays the primary, and lists every sample on press', async () => {
    const samples = setup()!;
    await userEvent.click(screen.getByRole('button', { name: 'Play primary voice sample for The Queen of Hearts' }));
    expect(samples.play).toHaveBeenCalledWith(QUEEN[0], 'The Queen of Hearts');
    expect(screen.queryByRole('list', { name: 'Voice samples of The Queen of Hearts' })).toBeNull();

    const count = screen.getByRole('button', { name: '3 samples' });
    expect(count.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(count);
    expect(count.getAttribute('aria-expanded')).toBe('true');
    const list = screen.getByRole('list', { name: 'Voice samples of The Queen of Hearts' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getByRole('button', { name: 'Play voice sample: Furious, to the court, 0:07' }).textContent).toBe('★ Furious, to the court · 0:07');
    await userEvent.click(within(list).getByRole('button', { name: 'Play voice sample: Sulking, 0:12' }));
    expect(samples.play).toHaveBeenLastCalledWith(QUEEN[1], 'The Queen of Hearts');
    await userEvent.click(count);
    expect(screen.queryByRole('list', { name: 'Voice samples of The Queen of Hearts' })).toBeNull();
  });

  it('a voice with one sample says "1 sample"', () => {
    setup(stand({ samplesOf: (name) => (name === 'The Queen of Hearts' ? [QUEEN[0]!] : []) }));
    expect(screen.getByRole('button', { name: '1 sample' })).toBeTruthy();
  });

  it('before the list is read nothing is said about samples', () => {
    setup(stand({ loaded: false, samplesOf: () => [], primaryOf: () => undefined }));
    expect(screen.queryByText(NO_SAMPLE_NOTE)).toBeNull();
    // The reference-clip button is on every voice, off, with the reason as its hint.
    expect(screen.getAllByRole('button', { name: 'Hear the reference clip' }).every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
  });

  it('a voice with no sample says why its button is off when pressed, and the take’s reason during a take', async () => {
    const idle = setup(stand({ primaryOf: () => undefined, samplesOf: () => [] }))!;
    await userEvent.click(screen.getAllByRole('button', { name: /reference clip/ })[0]!);
    expect(idle.say).toHaveBeenLastCalledWith(NO_SAMPLE_NOTE);
    cleanup();
    const held = setup(stand({ primaryOf: () => undefined, samplesOf: () => [], refusal: 'Not while recording. Stop the take first.' }))!;
    await userEvent.click(screen.getAllByRole('button', { name: /reference clip/ })[0]!);
    expect(held.say).toHaveBeenLastCalledWith('Not while recording. Stop the take first.');
  });

  it('the play controls are off with the refusal as their reason, and a press asks the player, which says why', async () => {
    const samples = setup(stand({ refusal: 'Not while recording. Stop the take first.' }))!;
    const control = screen.getByRole('button', { name: 'Play primary voice sample for The Queen of Hearts' });
    expect(control.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(control);
    expect(samples.play).toHaveBeenCalledTimes(1);
  });

  it('when the DAW cannot be heard nothing is added to the section: the play controls are off with the reason', () => {
    const why = "Can't tell whether a take is recording (last heard 12 s ago).";
    setup(stand({ refusal: why }));
    expect(screen.queryByText(why)).toBeNull();
    expect(screen.getByRole('button', { name: 'Play primary voice sample for The Queen of Hearts' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('a list that was never read draws no line: a voice says the samples were not read, not that there are none', async () => {
    const samples = setup(stand({ unread: true, samplesOf: () => [], primaryOf: () => undefined }))!;
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Shrill, impatient.')).toBeTruthy();
    await userEvent.click(screen.getAllByRole('button', { name: /hear/i })[0]!);
    expect(samples.say).toHaveBeenCalledWith('The voice samples were not read.');
  });

  it('a sample whose clip is missing is listed with why, and a press does nothing', async () => {
    const samples = setup()!;
    await userEvent.click(screen.getByRole('button', { name: '3 samples' }));
    const missing = screen.getByRole('button', { name: /^Play voice sample: Laughing, 0:03\. The audio file is missing\.$/ });
    expect(missing.getAttribute('aria-disabled')).toBe('true');
    expect(missing.textContent).toContain('Audio file missing');
    await userEvent.click(missing);
    expect(samples.play).not.toHaveBeenCalled();
  });

  it('the voice that is playing shows Stop and its progress', async () => {
    const samples = setup(stand({ activeId: 'q1', statusOf: (id) => (id === 'q1' ? 'playing' : 'idle'), progressOf: (id) => (id === 'q1' ? 0.4 : 0) }))!;
    expect(screen.getByRole('progressbar', { name: 'Voice sample for The Queen of Hearts' }).getAttribute('aria-valuenow')).toBe('40');
    await userEvent.click(screen.getByRole('button', { name: 'Stop voice sample for The Queen of Hearts' }));
    expect(samples.stop).toHaveBeenCalledTimes(1);
  });

  it('says listening is paused while a sample plays', () => {
    setup(stand({ listeningPaused: true }));
    expect(screen.getByRole('status').textContent).toBe('Listening paused while a voice sample plays');
  });

  it('says nothing about listening when it is not paused', () => {
    setup();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('pressing a listed sample twice hands the page two presses', async () => {
    const samples = setup()!;
    await userEvent.click(screen.getByRole('button', { name: '3 samples' }));
    const sulking = screen.getByRole('button', { name: 'Play voice sample: Sulking, 0:12' });
    await userEvent.dblClick(sulking);
    expect(samples.play).toHaveBeenCalledTimes(2);
  });

  it('a name in any script labels its controls as given', () => {
    const odd = 'مَلِكة القلوب 👑';
    const sampleOdd = sample('o1', { characterId: 'odd' });
    setup(stand({ samplesOf: (name) => (name === odd ? [sampleOdd] : []), primaryOf: (name) => (name === odd ? sampleOdd : undefined) }), [
      { id: 'odd', name: odd, voice: '', aliases: [odd] },
    ]);
    expect(screen.getByRole('button', { name: `Play primary voice sample for ${odd}` })).toBeTruthy();
  });
});

describe('voice keys in a chapter linked to a folder of voices (phase 5)', () => {
  const cast = [
    { id: 'queen', name: 'Queen', voice: '', aliases: ['Queen'] },
    { id: 'king', name: 'King of Hearts', voice: '', aliases: ['King of Hearts'] },
    { id: 'cook', name: 'Cook', voice: '', aliases: ['Cook'] },
  ];
  const keys = (over: Partial<import('./sections').VoiceKeys> = {}) => ({
    keyOf: (id: string) => (id === 'queen' ? '2' : undefined),
    speaks: (id: string) => id !== 'cook',
    add: vi.fn(),
    ...over,
  });

  it('a character on a voice past nine shows Shift and its digit (#3989)', () => {
    render(
      <VoicesInChapter
        voices={cast}
        voiceKeys={keys({ keyOf: (id) => (id === 'queen' ? '' : undefined), chordOf: (id) => (id === 'queen' ? ['Shift', 'Num 1'] : undefined) })}
      />,
    );
    expect(screen.getByRole('img', { name: 'Shift + Num 1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a track for Queen' })).toBeNull();
  });

  it('a character on a voice past nineteen says it has no key, not nothing (#3989)', () => {
    render(<VoicesInChapter voices={cast} voiceKeys={keys({ keyOf: (id) => (id === 'queen' ? '' : undefined) })} />);
    expect(screen.getByText('No key')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a track for Queen' })).toBeNull();
  });

  it('a character with a voice shows its key; a speaker with none offers a track; one only named offers nothing', async () => {
    const voiceKeys = keys();
    render(<VoicesInChapter voices={cast} voiceKeys={voiceKeys} />);
    expect(screen.getByRole('img', { name: 'Num 2' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Add a track for King of Hearts' }));
    expect(voiceKeys.add).toHaveBeenCalledWith('king');
    expect(screen.queryByRole('button', { name: 'Add a track for Cook' })).toBeNull();
  });

  it('during a take the add-track press is off with its reason', async () => {
    const voiceKeys = keys({ addWhy: 'Not while recording. Stop the take first.' });
    render(<VoicesInChapter voices={cast} voiceKeys={voiceKeys} />);
    const add = screen.getByRole('button', { name: /Add a track for King of Hearts/ });
    await userEvent.click(add);
    expect(voiceKeys.add).not.toHaveBeenCalled();
  });

  it('a chapter on one track draws no key column', () => {
    render(<VoicesInChapter voices={cast} />);
    expect(document.querySelector('[data-voice-key]')).toBeNull();
  });
});
