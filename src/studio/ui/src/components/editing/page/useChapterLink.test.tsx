// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '../../../overlay/overlayService';
import { resetOpenOnce } from '../../connection/useOpenOnce';
import type { ChapterAudio } from './chapterSource';
import { useChapterLink } from './useChapterLink';

const tracks = vi.hoisted(() => ({ state: { fromCopy: false, confirmedAt: null as number | null } }));
vi.mock('../../chapterTracks/ChapterTrackState', () => ({ useChapterTrackState: () => tracks.state }));

beforeEach(() => {
  resetOpenOnce();
  document.body.innerHTML = '';
  tracks.state = { fromCopy: false, confirmedAt: null };
});
afterEach(cleanup);

type Props = { audio: ChapterAudio; hold: boolean };
const ready: ChapterAudio = { kind: 'ready' };
const unlinked: ChapterAudio = { kind: 'unlinked' };
const render = (props: Props) =>
  renderHook((p: Props) => useChapterLink({ audio: p.audio, chapterId: 'c1', chapterName: 'Ch', daw: 'REAPER', hold: p.hold, onReread: () => {} }), {
    initialProps: props,
  });
const isOpen = (r: { result: { current: { dialog: unknown } } }) => r.result.current.dialog !== null;
function focusIn(html: string): void {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  (host.querySelector('#x') as HTMLElement).focus();
}

describe('the chapter-not-linked dialog by itself', () => {
  it('opens when the links were read and nothing is focused', () => {
    const r = render({ audio: ready, hold: false });
    r.rerender({ audio: unlinked, hold: false });
    expect(isOpen(r)).toBe(true);
  });

  it('does not open by itself after a step or a choice of chapter, whatever has focus, and the mark is there (#4643)', () => {
    const r = renderHook(() =>
      useChapterLink({ audio: unlinked, chapterId: 'c1', chapterName: 'Ch', daw: 'REAPER', hold: false, stepped: true, onReread: () => {} }),
    );
    expect(isOpen(r)).toBe(false);
    expect(r.result.current.indicator).not.toBeNull();
  });

  it('does not open by itself while the links are only the copy’s, and opens once a read proved them', () => {
    tracks.state = { fromCopy: true, confirmedAt: null };
    const r = render({ audio: unlinked, hold: false });
    expect(isOpen(r)).toBe(false);
    expect(r.result.current.indicator).not.toBeNull();
    tracks.state = { fromCopy: true, confirmedAt: 5 };
    r.rerender({ audio: unlinked, hold: false });
    expect(isOpen(r)).toBe(true);
  });

  it('a problem that appears while a dialog holds the page opens when the hold ends and nothing is focused', async () => {
    const r = render({ audio: ready, hold: false });
    focusIn('<div role="dialog"><button id="x">OK</button></div>');
    r.rerender({ audio: unlinked, hold: true });
    expect(isOpen(r)).toBe(false);
    document.body.innerHTML = '';
    r.rerender({ audio: unlinked, hold: false });
    // The closed popup's hand-back of the focus is waited for before anything is decided.
    await waitFor(() => expect(isOpen(r)).toBe(true));
  });

  it('waits for an open popup the page does not know of (#4325), and then leaves a narrator on a control alone', async () => {
    focusIn('<div role="dialog" tabindex="-1" id="x"></div>');
    const r = render({ audio: unlinked, hold: false });
    expect(isOpen(r)).toBe(false);
    document.body.innerHTML = '';
    focusIn('<main><button id="x">Audio engine</button></main>');
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(isOpen(r)).toBe(false);
    expect(r.result.current.indicator).not.toBeNull();
  });

  it('opens once that popup has closed with nothing focused (#4325)', async () => {
    focusIn('<div role="dialog" tabindex="-1" id="x"></div>');
    const r = render({ audio: unlinked, hold: false });
    expect(isOpen(r)).toBe(false);
    document.body.innerHTML = '';
    await waitFor(() => expect(isOpen(r)).toBe(true));
  });

  it('a narrator on a control when the hold ends keeps it, and the mark opens the dialog', () => {
    const r = render({ audio: unlinked, hold: true });
    focusIn('<main><button id="x">b</button></main>');
    r.rerender({ audio: unlinked, hold: false });
    expect(isOpen(r)).toBe(false);
  });

  it.each([
    ['a div with role button', '<div role="button" tabindex="0" id="x">b</div>'],
    ['a summary', '<details><summary id="x">s</summary></details>'],
    ['a div with a tabindex in a popover', '<div role="listbox"><div tabindex="0" id="x">o</div></div>'],
    ['a button in a nav inside main', '<main><nav><button id="x">crumb</button></nav></main>'],
  ])('treats %s as a control', (_name, html) => {
    const r = render({ audio: ready, hold: false });
    focusIn(html);
    r.rerender({ audio: unlinked, hold: false });
    expect(isOpen(r)).toBe(false);
  });

  it.each([
    ['the navigation rail aside', '<aside><a href="#" id="x">l</a></aside>'],
    ['a data-nav-rail', '<div data-nav-rail><button id="x">n</button></div>'],
    ['a nav outside the page', '<nav><button id="x">n</button></nav>'],
  ])('does not treat %s as a control', (_name, html) => {
    const r = render({ audio: ready, hold: false });
    focusIn(html);
    r.rerender({ audio: unlinked, hold: false });
    expect(isOpen(r)).toBe(true);
  });
});

describe('what is said for a narrator who cannot see the header (#4326)', () => {
  const said = () => overlay.getSnapshot().announcement;
  const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
  beforeEach(() => {
    vi.useFakeTimers();
    overlay.announce('');
  });
  afterEach(() => vi.useRealTimers());

  it('says the mark when it comes without its dialog, once', async () => {
    const r = render({ audio: { kind: 'reading' }, hold: false });
    focusIn('<main><button id="x">b</button></main>');
    r.rerender({ audio: unlinked, hold: false });
    await settle();
    expect(said()).toBe('Not linked to a track');
    overlay.announce('');
    r.rerender({ audio: { kind: 'unlinked' }, hold: false });
    await settle();
    expect(said()).toBe('');
  });

  it('says nothing when the dialog that opened by itself is closed again', async () => {
    const r = render({ audio: { kind: 'reading' }, hold: false });
    r.rerender({ audio: unlinked, hold: false });
    await settle();
    expect(isOpen(r)).toBe(true);
    act(() => (r.result.current.dialog as { props: { onClose: () => void } }).props.onClose());
    await settle();
    expect(isOpen(r)).toBe(false);
    expect(said()).toBe('');
  });

  it('says the mark once a popup that held the question has closed and left only the mark (#4325)', async () => {
    focusIn('<div role="dialog" tabindex="-1" id="x"></div>');
    const r = render({ audio: unlinked, hold: false });
    await settle();
    expect(said()).toBe('');
    document.body.innerHTML = '';
    focusIn('<main><button id="x">Audio engine</button></main>');
    // One step for the popup's hand-back and the decision, one for the sentence's own wait.
    await settle();
    await settle();
    expect(isOpen(r)).toBe(false);
    expect(said()).toBe('Not linked to a track');
  });

  it('leaves it to the dialog when that opens by itself', async () => {
    const r = render({ audio: { kind: 'reading' }, hold: false });
    r.rerender({ audio: unlinked, hold: false });
    await settle();
    expect(isOpen(r)).toBe(true);
    expect(said()).toBe('');
  });

  it('says that the tracks have been read', async () => {
    const r = render({ audio: { kind: 'reading' }, hold: false });
    r.rerender({ audio: ready, hold: false });
    await settle();
    expect(said()).toBe('Finished reading the tracks');
  });

  it('says nothing on a chapter that opens ready', async () => {
    render({ audio: ready, hold: false });
    await settle();
    expect(said()).toBe('');
  });
});

describe('a link that could not be checked (#3416)', () => {
  it('asks nothing by itself and leaves the mark to open the dialog; a track that is then really gone asks as before', () => {
    const unsure: ChapterAudio = { kind: 'missing', unchecked: { label: 'Can’t tell', why: 'REAPER did not answer' } };
    const r = render({ audio: unsure, hold: false });
    expect(isOpen(r)).toBe(false);
    expect(r.result.current.indicator).not.toBeNull();
    r.rerender({ audio: { kind: 'missing' }, hold: false });
    expect(isOpen(r)).toBe(true);
  });
});
