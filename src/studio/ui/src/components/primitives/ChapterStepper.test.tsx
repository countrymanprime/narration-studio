// @vitest-environment jsdom
import { gesture } from '../../input/gestures';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '../../overlay/overlayService';
import { CHAPTER_SAID_AFTER_MS, sayAfterChapter, ChapterStepper, ALL_CHAPTERS } from './ChapterStepper';
import { focusPageMain, pageTakesFocusFromLeavingPopups } from './focusReturn';

afterEach(cleanup);

const chapters = [
  { id: '1', name: 'Opening' },
  { id: '2', name: 'The long road north' },
  { id: '3', name: 'Coda' },
];

function setup(props: Partial<React.ComponentProps<typeof ChapterStepper>> = {}) {
  const onChange = vi.fn();
  const onStep = vi.fn();
  render(
    <ChapterStepper
      chapters={chapters}
      value="2"
      stepKeys={[[gesture('keyboard', 'ArrowLeft')], [gesture('keyboard', 'ArrowRight')]]}
      onChange={onChange}
      onStep={onStep}
      {...props}
    />,
  );
  return { onChange, onStep, user: userEvent.setup() };
}

describe('ChapterStepper tips', () => {
  const tip = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.hover(screen.getByRole('button', { name }));
    return (await screen.findByRole('tooltip')).textContent;
  };

  it('names the key when the page binds one, and only the name when it binds none', async () => {
    const keyed = setup();
    expect(await tip(keyed.user, 'Next chapter')).toBe('Next chapter (→)');
    cleanup();
    const bare = setup({ stepKeys: undefined });
    expect(await tip(bare.user, 'Next chapter')).toBe('Next chapter');
  });

  it('says why an arrow is off at either end, in place of the key', async () => {
    const first = setup({ value: '1' });
    expect(await tip(first.user, 'Previous chapter')).toBe('This is the first chapter');
    cleanup();
    const last = setup({ value: '3' });
    expect(await tip(last.user, 'Next chapter')).toBe('This is the last chapter');
  });

  it('a disabled stepper says why on both arrows, presses change nothing and the picker does not open', async () => {
    const { onStep, onChange, user } = setup({ disabled: 'Not while recording.' });
    expect(await tip(user, 'Next chapter')).toBe('Not while recording.');
    await user.click(screen.getByRole('button', { name: 'Next chapter' }));
    await user.click(screen.getByRole('button', { name: 'Previous chapter' }));
    await user.click(screen.getByRole('button', { name: /Change chapter/ }));
    expect(onStep).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('a stepper that is off says why on the picker too (Booth pass 3, walkthrough 4 item 13)', () => {
  it('the picker is a tab stop named by the reason, and hovering it shows the reason; it does not open', async () => {
    const { user, onChange } = setup({ disabled: 'Not while recording. Stop the take first.' });
    const stop = screen.getByRole('group', { name: 'Not while recording. Stop the take first.' });
    expect(stop.tabIndex).toBe(0);
    await user.hover(stop);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Not while recording. Stop the take first.');
    await user.click(stop);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('is the ordinary picker, with no wrapper and no extra tip, while the stepper is on', () => {
    setup();
    expect(screen.queryByRole('group', { name: /recording/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Chapter: The long road north/ }).getAttribute('disabled')).toBeNull();
  });
});

describe('ChapterStepper', () => {
  it('renders previous, next and the picker as one group, the arrows first so neither moves with the name (#4598)', () => {
    setup();
    const group = screen.getByRole('group', { name: 'Chapter' });
    expect(within(group).getByRole('button', { name: 'Previous chapter' })).toBeTruthy();
    expect(within(group).getByRole('button', { name: 'Next chapter' })).toBeTruthy();
    const picker = within(group).getByRole('button', { name: 'Chapter: The long road north. Change chapter' });
    expect(picker.getAttribute('aria-haspopup')).toBe('menu');
    expect(
      within(group)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Previous chapter', 'Next chapter', 'Chapter: The long road north. Change chapter']);
  });

  it('lists every chapter, All chapters first when allowed, marks the current one and returns focus on choosing', async () => {
    const { onChange, user } = setup({ allowAll: true });
    const picker = screen.getByRole('button', { name: /Change chapter/ });
    await user.click(picker);
    const items = await screen.findAllByRole('menuitemradio');
    expect(items.map((item) => item.textContent)).toEqual(['All chapters', 'Opening', 'The long road north', 'Coda']);
    expect(items[2].getAttribute('aria-checked')).toBe('true');
    expect(items[0].getAttribute('aria-checked')).toBe('false');
    await user.click(items[3]);
    expect(onChange).toHaveBeenCalledWith('3');
    await waitFor(() => expect(screen.queryByRole('menuitemradio')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(picker));
  });

  it('omits All chapters unless allowed', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Change chapter/ }));
    expect((await screen.findAllByRole('menuitemradio')).map((item) => item.textContent)).toEqual(['Opening', 'The long road north', 'Coda']);
  });

  it('reports the all choice as the ALL_CHAPTERS id', async () => {
    const { onChange, user } = setup({ allowAll: true });
    await user.click(screen.getByRole('button', { name: /Change chapter/ }));
    await user.click((await screen.findAllByRole('menuitemradio'))[0]);
    expect(onChange).toHaveBeenCalledWith(ALL_CHAPTERS);
  });

  it('steps with the arrows and stops at the ends', async () => {
    const { onStep, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Previous chapter' }));
    await user.click(screen.getByRole('button', { name: 'Next chapter' }));
    expect(onStep.mock.calls).toEqual([[-1], [1]]);
    cleanup();
    setup({ value: '1' });
    expect(screen.getByRole('button', { name: 'Previous chapter' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: 'Next chapter' }).getAttribute('aria-disabled')).toBeNull();
    cleanup();
    setup({ value: '3' });
    expect(screen.getByRole('button', { name: 'Next chapter' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('does not step from a disabled arrow', async () => {
    const { onStep, user } = setup({ value: '1' });
    await user.click(screen.getByRole('button', { name: 'Previous chapter' }));
    expect(onStep).not.toHaveBeenCalled();
  });

  it('enables both arrows when all chapters is selected', async () => {
    const { onStep, user } = setup({ allowAll: true, value: ALL_CHAPTERS });
    expect(screen.getByRole('button', { name: /Change chapter/ }).textContent).toContain('All chapters');
    await user.click(screen.getByRole('button', { name: 'Previous chapter' }));
    await user.click(screen.getByRole('button', { name: 'Next chapter' }));
    expect(onStep.mock.calls).toEqual([[-1], [1]]);
  });

  // Alignment audit cause M: sized from the labels, the picker was 123 px while chapters loaded and 253 px once they had, so the
  // arrows and the tools beside it jumped.
  it("is the mock's fixed 340 px at every width, cut where it does not fit, whatever the labels (#4645)", () => {
    setup({ allowAll: true });
    const picker = screen.getByRole('button', { name: /Change chapter/ });
    expect(picker.className).toContain(' w-[21.25rem] max-w-full min-w-0');
    expect(picker.getAttribute('style') ?? '').not.toContain('--chapter-ch');
    // The name starts at the left and the caret keeps to the right, not both centred in the box.
    expect(picker.firstElementChild!.className).toContain('flex-1');
    expect(picker.firstElementChild!.className).toContain('text-left');
  });

  // Issue 1718: at 390 px a picker sized to the longest chapter name pushed the Booth's top bar over its own contents.
  it('lets the picker shrink below 860 px: no minimum width, the label truncates', () => {
    setup();
    const picker = screen.getByRole('button', { name: /Change chapter/ });
    expect(picker.className).not.toMatch(/(^|\s)min-w-\[/);
    expect(picker.className).toContain('min-w-0');
    expect(within(picker).getByText('The long road north').className).toContain('truncate');
  });

  it('names the keys in the arrows tips and shows none on the picker', async () => {
    const { user } = setup({ stepKeys: [[gesture('keyboard', 'ArrowUp', ['Alt'])], [gesture('keyboard', 'ArrowDown', ['Alt'])]] });
    await user.hover(screen.getByRole('button', { name: 'Previous chapter' }));
    expect((await screen.findByRole('tooltip', undefined, { timeout: 2500 })).textContent).toBe('Previous chapter (Alt+↑)');
    expect(screen.getByRole('button', { name: /Change chapter/ }).textContent).not.toMatch(/Alt/);
  });

  it('opens with Enter, moves with arrows, closes with Escape and returns focus', async () => {
    const { user } = setup();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Previous chapter' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next chapter' }));
    await user.tab();
    const picker = screen.getByRole('button', { name: /Change chapter/ });
    expect(document.activeElement).toBe(picker);
    await user.keyboard('{Enter}');
    await screen.findAllByRole('menuitemradio');
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menuitemradio')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(picker));
  });

  // R3MS-19: in a narrow picker the label ran under the caret.
  it('keeps the caret its own width, so the label truncates before it', () => {
    render(
      <ChapterStepper chapters={[{ id: 'c1', name: 'Chapter 1 — Down the Rabbit-Hole' }]} value="c1" onChange={() => undefined} onStep={() => undefined} />,
    );
    expect(screen.getByText('▾').className).toContain('flex-none');
  });

  // R3PK-4: the picker drew the chapter's name in the Button's capitals.
  it('draws the chapter name in its own case inside the picker', () => {
    render(
      <ChapterStepper chapters={[{ id: 'c1', name: 'Chapter 1 — Down the Rabbit-Hole' }]} value="c1" onChange={() => undefined} onStep={() => undefined} />,
    );
    expect(screen.getByText('Chapter 1 — Down the Rabbit-Hole').className).toContain('normal-case');
  });

  it('draws each chapter’s detail after its name in the list, never in the picker’s label', async () => {
    const user = userEvent.setup();
    render(
      <ChapterStepper
        chapters={[
          { id: 'c1', name: 'Chapter 1', detail: 'Complete' },
          { id: 'c2', name: 'Chapter 2 — a very long name that has to truncate before its note', detail: '45%' },
          { id: 'c3', name: 'Chapter 3' },
        ]}
        value="c2"
        onChange={() => undefined}
        onStep={() => undefined}
      />,
    );
    const picker = screen.getByRole('button', { name: /Change chapter/ });
    expect(picker.textContent).not.toContain('45%');
    await user.click(picker);
    const items = await screen.findAllByRole('menuitemradio');
    expect(items.map((item) => item.querySelector('[data-chapter-detail]')?.textContent ?? null)).toEqual(['Complete', '45%', null]);
    expect(items[1].textContent).toBe('Chapter 2 — a very long name that has to truncate before its note45%');
    expect(items[1].querySelector('[data-chapter-detail]')?.className).toContain('flex-none');
  });
});

describe('ChapterStepper chapter list focus while it leaves', () => {
  const proto = Element.prototype as unknown as { getAnimations?: () => unknown[] };
  const original = proto.getAnimations;
  afterEach(() => {
    proto.getAnimations = original;
  });
  const leavingMenu = () => document.querySelector('[role="menu"][data-ending-style], [role="menu"][data-closed]');

  // The list is left with Escape and its exit is held until `end()`, as the Booth's 120 ms exit is while a key arrives.
  async function escapeWhileLeaving(onChange: (id: string) => void = vi.fn()) {
    let endExit: () => void = () => {};
    const finished = new Promise<void>((resolve) => (endExit = resolve));
    proto.getAnimations = () => [{ finished }];
    render(
      <main tabIndex={-1}>
        <ChapterStepper chapters={chapters} value="2" onChange={onChange} onStep={vi.fn()} />
      </main>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Change chapter/ }));
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    expect(leavingMenu()).not.toBeNull();
    const end = async () => {
      endExit();
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    };
    return { end, user };
  }

  it('gives focus back to the chapter button when the exit ends and no key took it', async () => {
    const { end } = await escapeWhileLeaving();
    await end();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /Change chapter/ })));
  });

  it('hands focus to <main> when a key took the page focus while it was leaving', async () => {
    const { end } = await escapeWhileLeaving();
    // What a Booth key does (`claimFocusForPage`): focus to the page first, then the mark. Base UI may already have put focus on the trigger by now, and the hand-off must still end on <main>.
    focusPageMain();
    pageTakesFocusFromLeavingPopups();
    await end();
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('main')));
  });

  it.each([
    ['a click', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: /Change chapter/ }))],
    [
      'Enter on its button',
      async (user: ReturnType<typeof userEvent.setup>) => {
        screen.getByRole('button', { name: /Change chapter/ }).focus();
        await user.keyboard('{Enter}');
      },
    ],
  ])('a list reopened by %s during its exit after a key marked it gives focus back to the chapter button on Escape', async (_how, reopen) => {
    const { end, user } = await escapeWhileLeaving();
    pageTakesFocusFromLeavingPopups();
    // The same popup element stays while it leaves, so the mark would stay with it: opening the list again clears it.
    await reopen(user);
    await waitFor(() => expect(leavingMenu()).toBeNull());
    await user.keyboard('{Escape}');
    await end();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /Change chapter/ })));
  });

  describe('an item of a list that is leaving', () => {
    // Space or Enter on the highlighted item (the keyboard left it focused while the exit ran) and a click both pick it: a chord's Space or a footswitch Enter
    // pressed inside the exit must not (#4125, the Booth: Ctrl+Alt+Space picked "Opening credits" and asked "Stop recording?").
    it.each([
      ['Space', { key: ' ', code: 'Space' }],
      ['Enter', { key: 'Enter', code: 'Enter' }],
      ['NumpadEnter', { key: 'Enter', code: 'NumpadEnter' }],
    ])('ignores %s on it', async (_name, key) => {
      const onChange = vi.fn();
      const { end } = await escapeWhileLeaving(onChange);
      const item = screen.getAllByRole('menuitemradio')[0];
      fireEvent.keyDown(item, key);
      fireEvent.keyUp(item, key);
      expect(onChange).not.toHaveBeenCalled();
      await end();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('ignores a click on it', async () => {
      const onChange = vi.fn();
      const { end } = await escapeWhileLeaving(onChange);
      fireEvent.click(screen.getAllByRole('menuitemradio')[0]);
      expect(onChange).not.toHaveBeenCalled();
      await end();
      expect(onChange).not.toHaveBeenCalled();
    });

    // A chord's Space with the list still OPEN is the page's too, not the highlighted chapter's: Base UI presses an item on the keydown of Space whatever else is
    // held, and Ctrl+Alt+Space (the Booth's switch between Record and Cold read) picked "Opening credits" with the list open and then asked "Stop recording?" (#4195).
    it.each([
      ['Ctrl+Space', { key: ' ', code: 'Space', ctrlKey: true }],
      ['Alt+Space', { key: ' ', code: 'Space', altKey: true }],
      ['Meta+Space', { key: ' ', code: 'Space', metaKey: true }],
      ['Ctrl+Alt+Space', { key: ' ', code: 'Space', ctrlKey: true, altKey: true }],
      ['Ctrl+Enter', { key: 'Enter', code: 'Enter', ctrlKey: true }],
      ['Alt+NumpadEnter', { key: 'Enter', code: 'NumpadEnter', altKey: true }],
    ])('an open list takes no %s press and stays open', async (_name, key) => {
      const { onChange, user } = setup();
      await user.click(screen.getByRole('button', { name: /Change chapter/ }));
      const item = (await screen.findAllByRole('menuitemradio'))[0];
      item.focus();
      fireEvent.keyDown(item, key);
      fireEvent.keyUp(item, key);
      expect(onChange).not.toHaveBeenCalled();
      expect(screen.getAllByRole('menuitemradio')).toHaveLength(3);
      expect(leavingMenu()).toBeNull();
    });

    it('an open list still takes a plain Space', async () => {
      const { onChange, user } = setup();
      await user.click(screen.getByRole('button', { name: /Change chapter/ }));
      const item = (await screen.findAllByRole('menuitemradio'))[0];
      item.focus();
      fireEvent.keyDown(item, { key: ' ', code: 'Space' });
      expect(onChange).toHaveBeenCalledWith('1');
    });

    it('is still picked while the list is open, and when it is opened again during the exit', async () => {
      const onChange = vi.fn();
      const { end, user } = await escapeWhileLeaving(onChange);
      await user.click(screen.getByRole('button', { name: /Change chapter/ }));
      await waitFor(() => expect(leavingMenu()).toBeNull());
      await user.click(screen.getAllByRole('menuitemradio')[0]);
      expect(onChange).toHaveBeenCalledWith('1');
      await end();
    });
  });
});

describe('ChapterStepper opening', () => {
  it('highlights the current chapter when the list opens, not the first row', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Chapter: .*Change chapter/ }));
    const current = await screen.findByRole('menuitemradio', { name: /The long road north/ });
    await waitFor(() => expect(document.activeElement).toBe(current));
  });
});

// #4057: a blank title left the picker as "▾" with the accessible name "Chapter: . Change chapter".
describe('a chapter with a blank title', () => {
  it('is still named, on the picker and in the list', async () => {
    const { user } = setup({
      chapters: [
        { id: '2', name: '  ' },
        { id: '3', name: '\u200B\u3164' },
      ],
    });
    const picker = screen.getByRole('button', { name: 'Chapter: Untitled chapter. Change chapter' });
    await user.click(picker);
    expect(await screen.findAllByRole('menuitemradio', { name: 'Untitled chapter' })).toHaveLength(2);
  });
});

describe('ChapterStepper double click', () => {
  it('moves one chapter on a double click of either arrow, and two separate clicks move two (#4242)', async () => {
    for (const name of ['Next chapter', 'Previous chapter']) {
      const { onStep, user } = setup();
      await user.dblClick(screen.getByRole('button', { name }));
      expect(onStep).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name }), { detail: 1 });
      expect(onStep).toHaveBeenCalledTimes(2);
      // Five quick clicks are counted 1 to 5: only the second is ignored.
      onStep.mockClear();
      for (const detail of [1, 2, 3, 4, 5]) fireEvent.click(screen.getByRole('button', { name }), { detail });
      expect(onStep).toHaveBeenCalledTimes(4);
      cleanup();
    }
  });
});

// A step is heard, not only seen (#4644), and a page that draws a new stepper for the new chapter keeps the narrator's place (#4643).
describe('ChapterStepper says the chapter a step opened', () => {
  const said = vi.spyOn(overlay, 'announce');
  afterEach(() => {
    vi.useRealTimers();
    said.mockClear();
  });
  const bar = (value: string, more: Partial<React.ComponentProps<typeof ChapterStepper>> = {}, key?: string) => (
    <ChapterStepper key={key} chapters={chapters} value={value} allowAll onChange={() => {}} onStep={() => {}} {...more} />
  );
  const wait = () => act(() => void vi.advanceTimersByTime(CHAPTER_SAID_AFTER_MS));
  const open = (value = '1') => {
    vi.useFakeTimers();
    return render(bar(value));
  };

  it('says nothing when the page opens', () => {
    open();
    wait();
    expect(said).not.toHaveBeenCalled();
  });

  it('says the chapter name once, and "All chapters" the same way', () => {
    const view = open();
    view.rerender(bar('2'));
    view.rerender(bar('2'));
    wait();
    expect(said.mock.calls).toEqual([['The long road north']]);
    view.rerender(bar(ALL_CHAPTERS));
    wait();
    expect(said).toHaveBeenLastCalledWith('All chapters');
  });

  it('says only the last of quick steps', () => {
    const view = open();
    view.rerender(bar('2'));
    act(() => void vi.advanceTimersByTime(CHAPTER_SAID_AFTER_MS - 1));
    view.rerender(bar('3'));
    wait();
    expect(said.mock.calls).toEqual([['Coda']]);
  });

  // #4326: what a page learns about the chapter is said after its name, in one sentence, so neither cuts the other off.
  it('says the chapter and then what the page adds, once, as one sentence, and for quick steps only the last', () => {
    const view = open();
    view.rerender(bar('2'));
    sayAfterChapter('Not linked to a track');
    view.rerender(bar('3'));
    sayAfterChapter('Not linked to a track');
    expect(said).not.toHaveBeenCalled();
    wait();
    expect(said.mock.calls).toEqual([['Coda. Not linked to a track.']]);
  });

  it('names the chapter again for something learned just after it was said, and not long after', () => {
    const view = open();
    view.rerender(bar('2'));
    wait();
    said.mockClear();
    act(() => void vi.advanceTimersByTime(300));
    sayAfterChapter('Finished reading the tracks');
    expect(said.mock.calls).toEqual([['The long road north. Finished reading the tracks.']]);
    said.mockClear();
    act(() => void vi.advanceTimersByTime(5000));
    sayAfterChapter('Not linked to a track');
    expect(said.mock.calls).toEqual([['Not linked to a track']]);
  });

  it('says nothing while it is off for a take, a step just before the take included', () => {
    const view = open();
    view.rerender(bar('2'));
    view.rerender(bar('2', { disabled: 'Not while recording.' }));
    view.rerender(bar('3', { disabled: 'Not while recording.' }));
    wait();
    expect(said).not.toHaveBeenCalled();
  });

  it('says nothing for a change the page says itself, and drops a step still waiting', () => {
    const view = open();
    view.rerender(bar('2'));
    view.rerender(bar('3', { quiet: true }));
    wait();
    expect(said).not.toHaveBeenCalled();
    view.rerender(bar('2'));
    wait();
    expect(said.mock.calls).toEqual([['The long road north']]);
  });

  it('says it from the stepper a page draws in place of the old one', () => {
    const view = open();
    view.rerender(bar('1', {}, 'a'));
    view.rerender(bar('2', {}, 'b'));
    wait();
    expect(said.mock.calls).toEqual([['The long road north']]);
  });

  it('says nothing, and takes no focus, on another page whose stepper is drawn as this one goes', () => {
    const view = open();
    view.rerender(bar('1', {}, 'a'));
    screen.getByRole('button', { name: 'Next chapter' }).focus();
    window.history.pushState(null, '', '/booth');
    view.rerender(bar('2', {}, 'b'));
    wait();
    expect(said).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
    window.history.pushState(null, '', '/');
  });

  it('says nothing once the stepper has left the page', async () => {
    const view = open();
    view.rerender(bar('2'));
    view.unmount();
    await act(async () => {});
    wait();
    expect(said).not.toHaveBeenCalled();
  });
});

describe('a ChapterStepper drawn in place of another keeps the keyboard where it was', () => {
  const bar = (key: string, value = '2') => (
    <div>
      <button type="button">Elsewhere</button>
      <ChapterStepper key={key} chapters={chapters} value={value} onChange={() => {}} onStep={() => {}} />
    </div>
  );

  it.each(['Previous chapter', 'Next chapter', 'Chapter: Coda. Change chapter'])('on %s', (name) => {
    const view = render(bar('a'));
    screen.getByRole('button', { name: name.replace('Coda', 'The long road north') }).focus();
    view.rerender(bar('b', '3'));
    expect(document.activeElement).toBe(screen.getByRole('button', { name }));
  });

  it('leaves a narrator who has gone elsewhere there', () => {
    const view = render(bar('a'));
    screen.getByRole('button', { name: 'Elsewhere' }).focus();
    view.rerender(bar('b'));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Elsewhere' }));
  });

  it('does not take focus when it comes back to a page later', async () => {
    const view = render(bar('a'));
    screen.getByRole('button', { name: 'Next chapter' }).focus();
    view.unmount();
    await act(async () => {});
    render(bar('b'));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('ChapterStepper keeps Home and End while it has the keyboard (#4386)', () => {
  it.each(['Home', 'End'])('%s does not scroll the page, and reaches the app’s keys first', (key) => {
    setup();
    let takenBefore: boolean | undefined;
    const app = (event: Event) => (takenBefore = event.defaultPrevented);
    document.addEventListener('keydown', app);
    try {
      expect(fireEvent.keyDown(screen.getByRole('button', { name: 'Next chapter' }), { key, code: key })).toBe(false);
      // A command rebound to the key, or the Booth's number pad (Num Lock off reads as these), would not run on a press already taken (#4895).
      expect(takenBefore).toBe(false);
    } finally {
      document.removeEventListener('keydown', app);
    }
  });

  it('leaves them to the page from anywhere else', () => {
    setup();
    expect(fireEvent.keyDown(document.body, { key: 'End', code: 'End' })).toBe(true);
  });
});

describe('ChapterStepper with the narrator’s own chapter keys (#4855)', () => {
  it('names them in the tips, and a chord it steps with does not open the list', async () => {
    const { user } = setup({ stepKeys: [[gesture('keyboard', 'ArrowUp', ['Ctrl'])], [gesture('keyboard', 'ArrowDown', ['Ctrl'])]] });
    const picker = screen.getByRole('button', { name: /^Chapter: / });
    picker.focus();
    await user.keyboard('{Control>}{ArrowDown}{/Control}');
    expect(screen.queryByRole('menu')).toBeNull();
    await user.tab({ shift: true });
    expect((await screen.findByRole('tooltip')).textContent).toBe('Next chapter (Ctrl+↓)');
  });
});

describe('ChapterStepper with two keys for a step (#4855)', () => {
  it('names the first, and neither opens the list', async () => {
    const next = [gesture('keyboard', 'ArrowDown', ['Ctrl']), gesture('keyboard', 'ArrowDown', ['Alt'])];
    const { user } = setup({ stepKeys: [[], next] });
    screen.getByRole('button', { name: /^Chapter: / }).focus();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await user.keyboard('{Control>}{ArrowDown}{/Control}');
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
