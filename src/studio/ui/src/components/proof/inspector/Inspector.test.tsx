// @vitest-environment jsdom
import { createEquivalenceMock } from '../../../api/mockHost/equivalences';
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { MAX_REVIEW_NOTE_LENGTH } from '../../../api/contracts/findings';
import { createMockApi } from '../../../api/mockApi';
import { useUnsavedDrafts } from '../../../studio/drafts/unsavedDrafts';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { createMockDawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { TRIM_LABEL } from './TrimGap';
import type { Finding } from '../../../types';
import { Inspector, type InspectorHostApi } from './Inspector';
import { inspectorFinding } from './testFinding';

afterEach(cleanup);

const ORDER = ['f1', 'f2'];
/** How many texts a close would ask about. */
const keptCount = () => renderHook(() => useUnsavedDrafts()).result.current.keptAll().length;

function setup(initial: Finding = inspectorFinding(), props: Partial<React.ComponentProps<typeof Inspector>> = {}) {
  const findingsReview = vi.fn(async (request: { id: string; evidenceVersion: string; status: Finding['review']['status']; note: string }) =>
    inspectorFinding({ id: request.id, version: request.evidenceVersion, review: { status: request.status, note: request.note } }),
  );
  const api: InspectorHostApi = {
    findingsReview,
    findingsGet: vi.fn(async (id: string) => inspectorFinding({ id })),
    ...createEquivalenceMock(async (id) => inspectorFinding({ id })),
    findingsLoop: vi.fn(async () => ({ outcome: 'looping' as const, loopStart: 0, loopEnd: 4 })),
    findingsStopLoop: vi.fn(async () => ({ outcome: 'stopped' as const, restored: 3, kept: 0 })),
    findingsThread: vi.fn(async (id: string) => inspectorFinding({ id })),
  };
  const handlers = { onSelect: vi.fn(), onChanged: vi.fn(), onOpenScript: vi.fn(), onOpenBooth: vi.fn() };
  const ui = (finding: Finding) => (
    <ApiProvider api={createMockApi()}>
      <Inspector finding={finding} api={api} order={ORDER} {...handlers} {...props} />
    </ApiProvider>
  );
  const view = render(ui(initial));
  return { ...view, api, findingsReview, ...handlers, recheck: (next: Finding) => view.rerender(ui(next)) };
}

const decision = (name: RegExp) => screen.getByRole('button', { name });

// #3114: jsdom has no layout, so this pins the structure; the real-page position is measured in the PR (Playwright, mock app).
describe('decision-buttons-stay-at-the-panel-bottom', () => {
  const stacked = () => vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['beside the list, at the bottom of the note’s own scroll', false, 'bottom-0'],
    ['stacked under it, at the bottom of the page', true, 'bottom-[calc(var(--page-gutter)*-1)]'],
  ])('holds the Decision label and its four buttons in one band that sticks to the bottom edge: %s', (_, narrow, edge) => {
    if (narrow) stacked();
    setup();
    const band = document.querySelector('[data-decision-band]') as HTMLElement;
    expect(band.className).toMatch(/\bsticky\b/);
    expect(band.className).toContain(edge);
    expect(within(band).getByText('Decision')).toBeTruthy();
    expect(within(band).getAllByRole('button')).toHaveLength(4);
  });
});

// qa-breaker on #3154: below 1180 px the Inspector stacks under the list, and a saved-decision toast covered the pinned band. Side by side, the page's
// toasts are placed off the panel's buttons (`useToastPlacement`), so the band needs no clearance.
describe('toasts-clear-the-decision-band-when-the-panel-is-stacked', () => {
  const clear = () => document.documentElement.style.getPropertyValue('--toast-clear');
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.style.removeProperty('--toast-clear');
  });
  const stub = (wide: boolean) => {
    vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 140 } as DOMRect);
  };

  it('raises toasts above the band by its height while the panel is stacked, and puts them back when it goes', () => {
    stub(false);
    const { unmount } = setup();
    expect(clear()).toBe('140px');
    unmount();
    expect(clear()).toBe('');
  });

  it('leaves toasts where they are when the panel sits beside the list', () => {
    stub(true);
    setup();
    expect(clear()).toBe('');
  });
});

// #3158, #3231: a band over 40% of the window (360x500 with 2x text is about 321 px) is not pinned, so Tab to "Previous note" is not left behind it.
// Beside the list the head is held too, so the two share that 40% (#4108). Every element here measures `height`.
describe('a-band-too-tall-for-the-window-is-not-pinned', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  it.each([
    [false, 140, true],
    [false, 321, false],
    [true, 90, true],
    [true, 140, false],
  ])('beside the list %s, with %i px parts at 500 px tall, pinned is %s', (beside, height, pinned) => {
    vi.stubGlobal('innerHeight', 500);
    vi.stubGlobal('matchMedia', () => ({ matches: beside, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height } as DOMRect);
    setup();
    const band = document.querySelector('[data-decision-band]') as HTMLElement;
    expect(/\bsticky\b/.test(band.className)).toBe(pinned);
    expect(document.querySelector('[data-inspector-scroll]')!.className.includes('scroll-mb-40')).toBe(pinned);
    // Too short a window: the whole card scrolls, head and all.
    if (beside) expect(document.querySelector('aside')!.className.includes('overflow-y-auto')).toBe(!pinned);
  });
});

describe('quotes-show-script-and-heard-with-the-diff', () => {
  it('draws the Script and Heard quotes with the difference struck and underlined, and no quotes without evidence', () => {
    setup();
    expect(document.querySelector('[data-quote=script]')!.textContent).toBe('I could not help it');
    expect([...document.querySelectorAll('[data-quote=script] del')].map((n) => n.textContent)).toEqual(['it']);
    expect([...document.querySelectorAll('[data-quote=heard] ins')].map((n) => n.textContent)).toEqual(['myself']);
    cleanup();
    setup(inspectorFinding({ manuscript: undefined }));
    expect(screen.queryByText('Script')).toBeNull();
  });
});

describe('an-empty-quote-names-the-side-that-is-empty', () => {
  it('says the script has nothing for extra words, and that nothing was heard for a skipped line', () => {
    setup(inspectorFinding({ manuscript: { expected: '', recorded: 'and then some' } }));
    expect(document.querySelector('[data-quote=script]')!.textContent).toBe('Nothing in the script');
    expect(document.querySelector('[data-quote=heard]')!.textContent).toBe('and then some');
    cleanup();
    setup(inspectorFinding({ manuscript: { expected: 'a line', recorded: '' } }));
    expect(document.querySelector('[data-quote=heard]')!.textContent).toBe('Nothing heard');
  });
});

describe('markup-is-only-four-tags', () => {
  it('shows a tag in the evidence as text and injects no element', () => {
    setup(inspectorFinding({ manuscript: { expected: 'a <img src=x> b', recorded: 'a <img src=x> b' } }));
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('[data-quote=heard]')!.textContent).toBe('a <img src=x> b');
  });
});

describe('decision-buttons-set-the-status-and-show-the-key', () => {
  it('saves a decision with the shown version, presses the chosen button and says it was saved', async () => {
    const t = setup();
    await userEvent.click(decision(/^Fine as read/));
    expect(t.findingsReview).toHaveBeenCalledWith({ id: 'f1', evidenceVersion: 'v1', status: 'dismissed', note: '' });
    expect(t.onChanged).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1' }), true);
    await waitFor(() => expect(decision(/^Fine as read/).getAttribute('aria-pressed')).toBe('true'));
    expect(screen.getByText('Saved: fine as read.')).toBeTruthy();
  });

  it('is named "Resolution" and keeps the other three unpressed', () => {
    setup();
    expect(within(screen.getByRole('group', { name: 'Resolution' })).getAllByRole('button')).toHaveLength(4);
  });
});

describe('reopen-appears-only-when-decided', () => {
  it('puts a decided note back to unreviewed through the same handler', async () => {
    const t = setup(inspectorFinding({ review: { status: 'deferred' } }));
    await userEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    expect(t.findingsReview).toHaveBeenCalledWith(expect.objectContaining({ status: 'unreviewed' }));
  });
});

describe('decision-note-keeps-its-limit-and-survives', () => {
  it('stops at 2,000 characters, counts only in the last 100, and sends the note with the decision', async () => {
    const t = setup();
    const note = screen.getByRole('textbox', { name: /Note with the decision/ });
    await userEvent.click(note);
    await userEvent.paste('x'.repeat(1000));
    expect(screen.queryByText(/of 2000/)).toBeNull();
    await userEvent.paste('y'.repeat(1000 + 50));
    expect((note as HTMLTextAreaElement).value).toHaveLength(MAX_REVIEW_NOTE_LENGTH);
    expect(screen.getByText('2000 of 2000')).toBeTruthy();
    await userEvent.click(decision(/^Defer/));
    expect(t.findingsReview).toHaveBeenCalledWith(expect.objectContaining({ status: 'deferred', note: 'x'.repeat(1000) + 'y'.repeat(1000) }));
  });

  it('keeps what is typed while the decision is being saved', async () => {
    const t = setup();
    let answer: () => void = () => undefined;
    t.findingsReview.mockImplementationOnce(
      (request) =>
        new Promise((resolve) => {
          answer = () =>
            resolve(inspectorFinding({ id: request.id, version: request.evidenceVersion, review: { status: request.status, note: request.note } }));
        }),
    );
    const box = () => screen.getByRole('textbox', { name: /Note with the decision/ }) as HTMLTextAreaElement;
    await userEvent.type(box(), 'one');
    await userEvent.click(decision(/^Defer/));
    await userEvent.type(box(), ' and two');
    answer();
    await waitFor(() => expect(t.onChanged).toHaveBeenCalled());
    t.recheck(t.onChanged.mock.calls[0]![0] as Finding);
    expect(box().value).toBe('one and two');
    expect(keptCount()).toBe(1);
  });

  it('keeps the typed note across a re-check', async () => {
    const t = setup();
    await userEvent.type(screen.getByRole('textbox', { name: /Note with the decision/ }), 'keep me');
    t.recheck(inspectorFinding());
    expect((screen.getByRole('textbox', { name: /Note with the decision/ }) as HTMLTextAreaElement).value).toBe('keep me');
  });
});

describe('confidence-line-is-a-number-or-a-reason', () => {
  it('says Confidence 0.91, or says why there is none with the reason as the tooltip', () => {
    setup(inspectorFinding({ confidence: 0.91 }));
    expect(screen.getByText('Confidence 0.91')).toBeTruthy();
    cleanup();
    setup(inspectorFinding({ confidence: null, confidence_reason: 'The recording was too noisy.' }));
    const line = screen.getByText('No confidence: The recording was too noisy.');
    expect(line.getAttribute('title')).toBe('The recording was too noisy.');
    expect(screen.queryByText(/^Confidence \d/)).toBeNull();
  });
});

describe('note-steps-and-banner-are-the-merged-ones', () => {
  it('takes the note back to its top when the evidence changes, so the banner is seen', () => {
    const t = setup();
    const note = document.querySelector('[data-inspector-scroll]')!;
    note.scrollTop = 200;
    t.recheck(inspectorFinding({ version: 'v2', heard: 'I could not help it' }));
    expect(note.scrollTop).toBe(0);
  });

  it('raises the banner above the quotes and makes every decision and step inert', async () => {
    const t = setup();
    t.recheck(inspectorFinding({ version: 'v2', heard: 'I could not help it' }));
    expect(screen.getByRole('alert').textContent).toContain('The evidence changed');
    for (const name of [/^Needs pickup/, /^Fix in edit/, /^Fine as read/, /^Defer/, /^Next note$/, /^Previous note$/]) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    await userEvent.click(decision(/^Fine as read/));
    expect(t.findingsReview).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Use the new evidence' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(decision(/^Fine as read/));
    expect(t.findingsReview).toHaveBeenCalledWith(expect.objectContaining({ evidenceVersion: 'v2' }));
  });

  it('steps through the notes', async () => {
    const t = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Next note' }));
    expect(t.onSelect).toHaveBeenCalledWith('f2');
  });
});

describe('slots-for-the-rest', () => {
  it('renders spot after the quotes and typeControl in place of the type label', () => {
    setup(inspectorFinding(), { spot: <div data-testid="spot" />, typeControl: <select aria-label="Type of finding" /> });
    expect(screen.getByTestId('spot')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Type of finding' })).toBeTruthy();
    expect(screen.queryByText('Misread')).toBeNull();
    cleanup();
    setup();
    expect(screen.queryByTestId('spot')).toBeNull();
    expect(screen.getByRole('button', { name: /^Fine as read/ })).toBeTruthy();
  });
});

describe('open-in-script-and-booth-are-links-not-moves', () => {
  it('hands the chapter to the caller’s handlers', async () => {
    const t = setup(inspectorFinding({ manuscript: { expected: 'a', recorded: 'b', chapter_id: 'chapter-2' } }));
    await userEvent.click(screen.getByRole('button', { name: 'Open this chapter in Script' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open this chapter in Booth' }));
    expect(t.onOpenScript).toHaveBeenCalledWith('chapter-2');
    expect(t.onOpenBooth).toHaveBeenCalledWith('chapter-2');
  });
});

// Issue #2251 item 30: a phrase said twice is a second take, fixed on Editing; the note says so and opens the line there.
describe('a-note-said-twice-opens-in-editing', () => {
  const said = inspectorFinding({
    category: 'duplicate_read',
    manuscript: { chapter_id: 'c-1', expected: 'I could not help it', recorded: 'sorry I could not help it' },
    evidence: { kind: 'EXTRA', repeat_of: 'I could not help it' },
  });

  it('says the words were said twice and opens the finding on Editing', () => {
    const onOpenEditing = vi.fn();
    setup(said, { onOpenEditing });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Said twice');
    expect(screen.getByText('Said twice. The second take is on Editing, where you can keep both, compare them or delete one.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open in Editing' }));
    expect(onOpenEditing).toHaveBeenCalledWith('c-1', 'f1');
  });

  it('says where the second read is for a retake after the last audio, and opens its paragraph on Editing', () => {
    const onOpenEditing = vi.fn();
    const manuscript = { ...said.manuscript, chapter_id: 'c-1', span: { paragraph_id: 'p-12' } };
    setup({ ...said, manuscript, evidence: { ...said.evidence, after_last_audio: true } }, { onOpenEditing });
    expect(screen.getByText('Said twice. The second read is after the last audio, at the end of the chapter.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open in Editing' }));
    expect(onOpenEditing).toHaveBeenCalledWith('c-1', 'f1', 'p-12');
  });

  it('says which paragraph was read again, and when, in the note of a retake', () => {
    const evidence = { ...said.evidence, after_last_audio: true, paragraph: 12, last_paragraph: 14 };
    setup({ ...said, evidence, time_range: { start: 842, end: 849 } }, { onOpenEditing: vi.fn() });
    expect(screen.getByText('¶ 12 to 14 were read again after the last audio, at 00:14:02.000.')).toBeTruthy();
  });

  it('offers Put the old read back for a retake that was used, in place of the way to Editing', () => {
    setup({ ...said, evidence: { ...said.evidence, after_last_audio: true, used: true } }, { onOpenEditing: vi.fn() });
    expect(screen.getByRole('button', { name: 'Put the old read back' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open in Editing' })).toBeNull();
  });

  it('offers nothing for any other note, or with no chapter or no handler', () => {
    setup(inspectorFinding({ manuscript: { chapter_id: 'c-1', expected: 'a', recorded: 'b' } }), { onOpenEditing: vi.fn() });
    expect(screen.queryByRole('button', { name: 'Open in Editing' })).toBeNull();
    cleanup();
    setup({ ...said, manuscript: { expected: 'x', recorded: 'x x' } }, { onOpenEditing: vi.fn() });
    expect(screen.queryByRole('button', { name: 'Open in Editing' })).toBeNull();
    cleanup();
    setup(said);
    expect(screen.queryByRole('button', { name: 'Open in Editing' })).toBeNull();
  });
});

// #4445: trimming a gap is a fix in the edit, and is saved as one: it does not put the line on Pickups.
describe('trim-the-gap-saves-fix-in-edit', () => {
  it('decides the trimmed note Fix in edit', async () => {
    const finding = inspectorFinding({
      analyzer: 'pacing',
      category: 'pacing',
      source: { item_guid: 'g1' },
      time_range: { start: 20, end: 23 },
      manuscript: { chapter_id: 'chapter-1' },
      evidence: { duration_seconds: 3 },
    });
    const daw = createMockDawClient(DAW_SETUPS.reaper, {
      chapterIds: ['chapter-1'],
      candidateIds: [],
      findingIds: [],
      trimItems: { g1: { start: 0, length: 60 } },
    });
    const findingsReview = vi.fn(async () => finding);
    render(
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{ daw }}>
          <Inspector
            finding={finding}
            api={
              {
                findingsReview,
                findingsGet: vi.fn(async () => finding),
                findingsThread: vi.fn(async () => finding),
              } as unknown as InspectorHostApi
            }
            order={ORDER}
            onSelect={vi.fn()}
            onChanged={vi.fn()}
            onOpenScript={vi.fn()}
            onOpenBooth={vi.fn()}
          />
        </PortOverrides>
      </ApiProvider>,
    );
    const trim = () => screen.getByRole('button', { name: TRIM_LABEL });
    await waitFor(() => expect(trim().getAttribute('aria-disabled')).not.toBe('true'));
    await waitFor(() => expect((trim() as HTMLButtonElement).disabled).toBe(false));
    await userEvent.click(trim());
    await waitFor(() => expect(findingsReview).toHaveBeenCalledWith(expect.objectContaining({ status: 'accepted', fix: 'edit' })));
  });
});
