// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
