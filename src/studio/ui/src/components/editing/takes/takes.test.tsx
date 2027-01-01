// @vitest-environment jsdom
import { defaultKeymap } from '../../../input/keymap';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS, type DawSetupId } from '../../../fixtures/daw';
import { overlay } from '../../../overlay/overlayService';
import { createMockDawClient } from '../../../ports/daw';
import type { DawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { createJournal, type Journal } from '../../../studio/journal/createJournal';
import { buildWordMenu } from '../menu/wordMenuRegistry';
import { marksDoc } from '../script/scriptFixtures';
import { summarize } from '../model';
import { Diff } from './TakeDiff';
import { TakeChip } from './TakeChip';
import { TakeLines } from './TakeLines';
import { registerTakeControl } from './takeControls';
import { useKeepTakes } from './keepTake';
import { useLineTakes } from './useLineTakes';
import { useTakesGate } from './useTakesGate';
import { registerTakesMenuSection } from './takesMenuSection';
import { measuredPassage, partlyMeasuredPassage, retakePassage, singleTakePassage, unevenPassage } from './takeFixtures';
import { takeDiff } from './diff';
import type { LinePassage } from './types';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let journal: Journal;
let daw: DawClient;
let useTake: ReturnType<typeof vi.fn>;
let toast: ReturnType<typeof vi.spyOn>;
let toastUndo: ReturnType<typeof vi.spyOn>;
let lineHook: ReturnType<typeof useLineTakes>;
let played: string[];

function makeDaw(setup: DawSetupId = 'reaper', refuse?: string): DawClient {
  const base = createMockDawClient(DAW_SETUPS[setup], { chapterIds: ['5'], candidateIds: ['t-7', 't-8', 't-9'], findingIds: [] });
  useTake = vi.fn(async (...args: Parameters<DawClient['useTake']>) =>
    refuse ? { ok: false, changed: false, message: refuse, undoSteps: 0, refused: refuse } : base.useTake(...args),
  );
  return { ...base, useTake: useTake as DawClient['useTake'] };
}

function Page({ passage }: { passage: LinePassage }) {
  const { kept, keep } = useKeepTakes(journal);
  const gate = useTakesGate();
  const [playing, setPlaying] = useState<string | null>(null);
  const playingRef = useRef<string | null>(null);
  const line = useLineTakes(passage, keep);
  lineHook = line;
  return (
    <main>
      <button
        type="button"
        data-end-play
        onClick={() => {
          playingRef.current = null;
          setPlaying(null);
        }}
      >
        end play
      </button>
      <TakeChip passage={passage} open={line.open} keptId={kept[passage.id] ?? null} controls={`takes-${passage.id}`} onToggle={line.toggle} />
      {line.open ? (
        <TakeLines
          passage={passage}
          onTake={line.onTake}
          keptId={kept[passage.id] ?? null}
          playingId={playing}
          gate={gate}
          onKeep={(t) => void keep(passage, t)}
          onPlay={(t) => {
            // Called again for the take that plays, it stops: only a start is a play.
            if (playingRef.current !== t.id) played.push(`${t.sourceFile}:${t.sourceStart}+${t.sourceLength}`);
            playingRef.current = playingRef.current === t.id ? null : t.id;
            setPlaying(playingRef.current);
          }}
        />
      ) : null}
    </main>
  );
}

const mount = (passage: LinePassage = measuredPassage(), setup: DawSetupId = 'reaper', refuse?: string) => {
  daw = makeDaw(setup, refuse);
  return render(
    <ApiProvider api={createMockApi()}>
      <PortOverrides clients={{ daw }}>
        <Page passage={passage} />
      </PortOverrides>
    </ApiProvider>,
  );
};
const chip = () => screen.getByRole('button', { name: /\d takes?/ });
const flush = () => act(async () => {});

beforeEach(() => {
  journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' });
  toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
  toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => {});
  played = [];
});

describe('chip-under-a-line-with-more-than-one-take', () => {
  it('says how many takes, which is active and whether it is chosen, and opens the takes in place', () => {
    mount();
    expect(chip().textContent).toContain('3 takes');
    expect(chip().textContent).toContain('T-7');
    expect(chip().textContent).toContain('To choose');
    expect(chip().getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-takes]')).toBeNull();
    fireEvent.click(chip());
    expect(chip().getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelectorAll('[data-takes] [data-take]')).toHaveLength(3);
  });
  // R3ED-12, XED-2: the chip may shrink inside a narrow script column instead of running past the card.
  it('never grows wider than its column', () => {
    mount();
    expect(chip().className).toContain('max-w-full');
  });
  it('a line with one take has a chip too, in the singular, so its takes can be reached', () => {
    mount(singleTakePassage());
    expect(chip().textContent).toContain('1 take');
    expect(chip().textContent).not.toContain('1 takes');
    expect(chip().textContent).toContain('To choose');
    fireEvent.click(chip());
    expect(document.querySelectorAll('[data-takes] [data-take]')).toHaveLength(1);
  });
  it('offers no Keep on a line with one take: there is nothing to choose and such a line never reads Kept', () => {
    mount(singleTakePassage());
    fireEvent.click(chip());
    expect(document.querySelectorAll('[data-take]')).toHaveLength(1);
    expect(document.querySelector('[data-tkeep]')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Keep / })).toBeNull();
    // Play is still there.
    expect(document.querySelector('[data-tplay]')).not.toBeNull();
  });
  // #4124: a held Enter repeats keydown and each repeat would press Play again (a take toggling with every repeat).
  it("a repeated keydown on a take's Play is prevented, so a held key presses it once", () => {
    mount(singleTakePassage());
    fireEvent.click(chip());
    const play = document.querySelector('[data-tplay]')!;
    expect(fireEvent.keyDown(play, { key: 'Enter', repeat: false })).toBe(true);
    for (const key of ['Enter', ' ']) expect(fireEvent.keyDown(play, { key, repeat: true })).toBe(false);
  });
  it('says Stacked or Duplicate read where the line is, and Kept above both', () => {
    const base = { passage: measuredPassage(), open: false, onToggle: () => {} };
    const { rerender } = render(<TakeChip {...base} keptId={null} stacked />);
    expect(chip().textContent).toContain('Stacked');
    rerender(<TakeChip {...base} keptId={null} duplicate />);
    expect(chip().textContent).toContain('Duplicate read');
    expect(chip().textContent).not.toContain('To choose');
    rerender(<TakeChip {...base} keptId="t-8" stacked duplicate />);
    expect(chip().textContent).toContain('Kept');
    expect(chip().textContent).not.toContain('Stacked');
  });
  it('draws a bar for each take, the active one filled', () => {
    mount();
    const pips = chip().querySelectorAll('span[aria-hidden] > i');
    expect(pips).toHaveLength(3);
    expect(pips[0]?.className).toContain('w-3.5');
    expect(pips[0]?.className).toContain('bg-[var(--accent)]');
    expect(pips[1]?.className).not.toContain('bg-[var(--accent)]');
  });
});

describe('each-take-is-a-sub-line-with-its-evidence', () => {
  it('draws the length, the matched share, the figures and the Diff against the script', () => {
    mount();
    fireEvent.click(chip());
    const row = document.querySelector<HTMLElement>('[data-take="t-8"]')!;
    // The take's length as a bar; no invented waveform (the page has one, docked above the bar).
    expect(row.querySelector('[data-take-length]')).not.toBeNull();
    expect(row.querySelector('svg.mini')).toBeNull();
    expect(row.textContent).toContain('90%');
    expect(row.querySelector('[data-evidence]')!.textContent).toMatch(
      /Matched 90%.*Pause 1\.2 s.*Level −20\.4 dB.*Noise −61\.0 dB.*Clarity: Not measured.*Breaths 2/,
    );
    expect(row.querySelector('del')!.textContent).toBe('won’t');
    expect(row.querySelector('ins')!.textContent).toBe('don’t');
  });
  // XED-9, R3ED-12: every take's name, length bar, share and buttons sit in the same grid columns, and the rows, the note and the suggestion
  // share the chip's left edge (no second indent under a rule).
  it('lays every take out on one grid, at the chip’s left edge', () => {
    mount();
    fireEvent.click(chip());
    const grids = [...document.querySelectorAll<HTMLElement>('[data-take] [data-take-grid]')];
    expect(grids.length).toBeGreaterThan(1);
    for (const grid of grids) expect(grid.className).toContain('grid-cols-[minmax(0,13rem)_minmax(2rem,1fr)_2.75rem_4.25rem]');
    const group = document.querySelector<HTMLElement>('[data-takes]')!;
    expect(group.className).not.toMatch(/border-l|pl-3/);
  });
  it('a figure that is a reason reads as the reason, and a take with none says why', () => {
    mount(partlyMeasuredPassage());
    fireEvent.click(chip());
    expect(document.querySelector('[data-take="t-8"] [data-evidence]')!.textContent).toContain('Pause: The file is not on this machine.');
    expect(document.querySelector('[data-take="t-9"] [data-evidence]')!.textContent).toContain('Matched: This take was not aligned');
    expect(document.querySelector('[data-take="t-9"]')!.textContent).toContain('This take cannot be heard.');
  });
  it('marks left-out words as missing (a dashed box) and added words as extra (italic with a bar), not by colour alone, and shortens a long run', () => {
    const { container } = render(<Diff parts={takeDiff('a b c d e f g h tail', 'a tail x')} />);
    expect(container.querySelector('del')!.style.outline).toContain('dashed');
    expect(container.querySelector('ins')!.style.fontStyle).toBe('italic');
    expect(container.querySelector('del')!.textContent).toBe('b c … (7 words)');
    // The browser's own strike (del) and underline (ins) are switched off, so the registry's shape is the only mark.
    expect(getComputedStyle(container.querySelector('del')!).textDecorationLine).toBe('none');
    expect(getComputedStyle(container.querySelector('ins')!).textDecorationLine).toBe('none');
    expect(container.textContent).toContain('left out: ');
    expect(container.textContent).toContain('added: ');
  });
});

describe('suggestion-is-a-chip-with-evidence-never-applied', () => {
  it('shows Suggested on one take with a confidence, calls no useTake and preselects nothing', async () => {
    mount();
    await flush();
    fireEvent.click(chip());
    expect(document.querySelector('[data-suggested]')!.textContent).toMatch(/Suggested: T-7/);
    expect(document.querySelector('[data-take="t-7"]')!.textContent).toContain('Suggested');
    expect(document.querySelector('[data-suggested]')!.textContent).toMatch(/(High|Medium|Low) · \d\.\d\d/);
    expect(useTake).not.toHaveBeenCalled();
    expect(document.querySelector('[data-on-key]')).toBeNull();
    expect(chip().textContent).toContain('To choose');
  });
  it('says "Not comparable yet" with the reason and the steps that would make it surer', () => {
    mount(unevenPassage());
    fireEvent.click(chip());
    const s = document.querySelector('[data-suggested]')!;
    expect(s.textContent).toContain('Not comparable yet');
    expect(s.querySelector('[data-why]')!.textContent).toMatch(/dB apart/);
    expect([...s.querySelectorAll('[data-step]')].map((e) => e.getAttribute('data-step'))).toContain('normalise');
    expect(s.querySelector('button')).toBeNull();
  });
});

describe('keep-calls-the-daw-and-offers-undo', () => {
  it('the Keep button calls useTake once, offers the usual Undo and only then shows Kept', async () => {
    mount();
    await flush();
    fireEvent.click(chip());
    fireEvent.click(screen.getByRole('button', { name: 'Keep T-8' }));
    expect(chip().textContent).toContain('To choose');
    await flush();
    expect(useTake).toHaveBeenCalledTimes(1);
    expect(useTake).toHaveBeenCalledWith('5', 10, 20, 't-8');
    expect(toastUndo).toHaveBeenCalledTimes(1);
    expect(chip().textContent).toContain('Kept');
    expect(document.querySelector('[data-take="t-8"]')!.textContent).toContain('Kept');
  });
  it('Undo puts the active take back; once a later change came after it says so', async () => {
    mount();
    await flush();
    fireEvent.click(chip());
    fireEvent.click(screen.getByRole('button', { name: 'Keep T-8' }));
    await flush();
    const undo = toastUndo.mock.calls[0][1] as () => Promise<{ ok: boolean }>;
    await act(async () => {
      expect((await undo()).ok).toBe(true);
    });
    expect(useTake).toHaveBeenLastCalledWith('5', 10, 20, 't-7');
    // Behaviour changed: the take the DAW has active again (T-7) reads Kept, as Proof reads it, instead of going back to "To choose".
    expect(chip().textContent).toContain('Kept');
    fireEvent.click(screen.getByRole('button', { name: 'Keep T-8' }));
    await flush();
    const first = toastUndo.mock.calls[1][1] as () => Promise<{ ok: boolean; refusal?: { reason: string } }>;
    await act(async () => {
      await journal.act({
        label: 'Later change',
        touches: ['other'],
        daw: true,
        run: async () => ({ ok: true, value: 1 }),
        undo: async () => ({ ok: true, value: 1 }),
      });
    });
    await act(async () => {
      const r = await first();
      expect(r.ok).toBe(false);
      expect(r.refusal!.reason).toContain("Undo 'Later change' first");
    });
  });
  // #2945: the entry named no DAW action, so the journal asked the DAW about nothing and always refused with "last action is not this one".
  it('Undo asks the DAW whether its last action is a use_take of one step, and goes through when it is', async () => {
    const asked: unknown[] = [];
    journal = createJournal({
      dawName: () => 'REAPER',
      dawLastAction: async (action) => {
        asked.push(action);
        return action?.kind === 'use_take' ? 'this' : 'other';
      },
    });
    mount();
    await flush();
    fireEvent.click(chip());
    fireEvent.click(screen.getByRole('button', { name: 'Keep T-8' }));
    await flush();
    const undo = toastUndo.mock.calls[0][1] as () => Promise<{ ok: boolean }>;
    await act(async () => {
      expect((await undo()).ok).toBe(true);
    });
    expect(asked).toEqual([{ kind: 'use_take', steps: 1 }]);
    expect(useTake).toHaveBeenLastCalledWith('5', 10, 20, 't-7');
  });
  it('Undo is refused with the DAW’s sentence once the DAW’s last action is another one, and the take stays kept', async () => {
    journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async (action) => (action?.kind === 'use_take' ? 'other' : 'this') });
    mount();
    await flush();
    fireEvent.click(chip());
    fireEvent.click(screen.getByRole('button', { name: 'Keep T-8' }));
    await flush();
    const undo = toastUndo.mock.calls[0][1] as () => Promise<{ ok: boolean; refusal?: { reason: string } }>;
    await act(async () => {
      const r = await undo();
      expect(r.ok).toBe(false);
      expect(r.refusal!.reason).toBe("REAPER's last action is not this one, so it was left alone. Use Edit > Undo in REAPER.");
    });
    expect(useTake).toHaveBeenCalledTimes(1);
    expect(chip().textContent).toContain('Kept');
  });
  it('after a keep exactly one row reads Kept and none still reads Active (the lines have not been read again)', async () => {
    mount();
    await flush();
    fireEvent.click(chip());
    fireEvent.click(screen.getByRole('button', { name: 'Keep T-8' }));
    await flush();
    const rows = [...document.querySelectorAll('[data-take]')].map((row) => ({ id: row.getAttribute('data-take'), text: row.textContent ?? '' }));
    expect(rows.filter((r) => /Kept/i.test(r.text)).map((r) => r.id)).toEqual(['t-8']);
    expect(rows.filter((r) => /Active/i.test(r.text))).toEqual([]);
  });
  it('a refusal shows the DAW’s own sentence and changes nothing', async () => {
    mount(measuredPassage(), 'reaper', 'The take is no longer in the project.');
    await flush();
    fireEvent.click(chip());
    fireEvent.click(screen.getByRole('button', { name: 'Keep T-8' }));
    await flush();
    expect(toast).toHaveBeenCalledWith('The take is no longer in the project.', { tone: 'error' });
    expect(toastUndo).not.toHaveBeenCalled();
    expect(chip().textContent).toContain('To choose');
    expect(await journal.entries()).toHaveLength(0);
  });
  it('is off with the setup’s sentence where the DAW cannot choose a take', async () => {
    mount(measuredPassage(), 'reaper-off');
    await flush();
    fireEvent.click(chip());
    const keep = screen.getByRole('button', { name: 'Keep T-8' });
    expect(keep.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(keep);
    await flush();
    expect(useTake).not.toHaveBeenCalled();
  });
});

describe('t-keys-walk-the-takes', () => {
  it('T opens the takes and puts the keys on the active take; T and Shift+T walk round; aria-activedescendant follows', async () => {
    mount();
    await flush();
    act(() => lineHook.handlers.takes(1));
    expect(chip().getAttribute('aria-expanded')).toBe('true');
    const group = () => document.querySelector('[data-takes]')!;
    expect(group().getAttribute('aria-activedescendant')).toBe('take-ps-9-t-7');
    act(() => lineHook.handlers.takes(1));
    expect(group().getAttribute('aria-activedescendant')).toBe('take-ps-9-t-8');
    act(() => lineHook.handlers.takes(-1));
    act(() => lineHook.handlers.takes(-1));
    expect(group().getAttribute('aria-activedescendant')).toBe('take-ps-9-t-9');
    expect(document.getElementById('take-ps-9-t-9')!.getAttribute('data-on-key')).toBe('true');
  });
  it('Enter keeps the take the keys are on, and again says it is kept already', async () => {
    mount();
    await flush();
    act(() => lineHook.handlers.takes(1));
    act(() => lineHook.handlers.takes(1));
    act(() => lineHook.handlers.keep());
    await flush();
    expect(useTake).toHaveBeenCalledTimes(1);
    expect(useTake).toHaveBeenCalledWith('5', 10, 20, 't-8');
    act(() => lineHook.handlers.keep());
    await flush();
    expect(useTake).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith('T-8 is already kept.');
  });
  it('a line with one take opens on T and folds on the next', () => {
    mount(singleTakePassage());
    act(() => lineHook.handlers.takes(1));
    expect(lineHook.open).toBe(true);
    act(() => lineHook.handlers.takes(1));
    expect(lineHook.open).toBe(false);
    expect(toast).not.toHaveBeenCalled();
  });
});

describe('play-a-take-and-look-again', () => {
  it('plays the take’s own source range and has no delete control', async () => {
    mount();
    fireEvent.click(chip());
    fireEvent.click(screen.getByRole('button', { name: 'Play T-9' }));
    expect(played).toEqual(['t-9.wav:12+8']);
    expect(screen.getByRole('button', { name: 'Stop T-9' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /delete|remove/i })).toBeNull();
    fireEvent.click(chip());
    fireEvent.click(chip());
    expect(document.querySelectorAll('[data-take]')).toHaveLength(3);
  });
});

describe('placed-says-how-it-was-placed', () => {
  it('“Placed exactly” for map and “Aligned to the text” for aligned', () => {
    mount();
    fireEvent.click(chip());
    expect(document.querySelector('[data-take="t-7"]')!.textContent).toContain('Placed exactly');
    expect(document.querySelector('[data-take="t-8"]')!.textContent).toContain('Aligned to the text');
  });
});

describe('menu-section-offers-the-takes', () => {
  const selection = () => {
    const doc = marksDoc();
    const keys = [doc.items[0].key];
    return { doc, keys, summary: summarize(doc, keys, [], (s) => s), play: () => {}, notify: () => {} };
  };
  it('lists a retake’s Keep off with its reason, and no Keep for the one take in the line’s place', () => {
    const passage = retakePassage();
    const remove = registerTakesMenuSection({
      keymap: () => defaultKeymap(),
      passageOf: () => passage,
      show: () => {},
      keep: () => {},
      gate: () => ({ ok: true }),
    });
    const keeps = buildWordMenu(selection())
      .groups.flat()
      .filter((i) => i.key.startsWith('keep-take'));
    remove();
    expect(keeps.map((i) => [i.key, i.unavailable])).toEqual([['keep-take-after:f1', 'Not yet.']]);
  });
  it('names a retake’s item for what it does', () => {
    const passage = retakePassage();
    passage.takes[1] = { ...passage.takes[1]!, useReason: undefined };
    const keep = vi.fn();
    const remove = registerTakesMenuSection({ keymap: () => defaultKeymap(), passageOf: () => passage, show: () => {}, keep, gate: () => ({ ok: true }) });
    const item = buildWordMenu(selection())
      .groups.flat()
      .find((i) => i.key === 'keep-take-after:f1')!;
    remove();
    expect(item.label).toBe('Use the new read (Retake after the last audio)…');
  });

  it('offers Show takes of this line and one Keep per take with the active one marked, and runs them', () => {
    const passage = measuredPassage();
    const keep = vi.fn();
    const show = vi.fn();
    const remove = registerTakesMenuSection({ keymap: () => defaultKeymap(), passageOf: () => passage, show, keep, gate: () => ({ ok: true }) });
    const items = buildWordMenu(selection()).groups.flat();
    remove();
    expect(items.map((i) => i.label)).toEqual(['Show takes of this line', 'Keep T-7 (active)', 'Keep T-8', 'Keep T-9']);
    // XED-21: its key is drawn as a key at the row's end like every other menu shortcut, not "(T)" in the label.
    expect(items[0].shortcut).toEqual(['T']);
    items[0].onSelect();
    items[2].onSelect();
    expect(show).toHaveBeenCalledWith(passage);
    expect(keep).toHaveBeenCalledWith(passage, passage.takes[1]);
  });
  it('is off with the DAW’s reason when it cannot, and offers no Keep on a line with one take', () => {
    const remove = registerTakesMenuSection({
      keymap: () => defaultKeymap(),
      passageOf: () => measuredPassage(),
      show: () => {},
      keep: () => {},
      gate: () => ({ ok: false, reason: 'REAPER is not running.' }),
    });
    const items = buildWordMenu(selection()).groups.flat();
    remove();
    expect(items.filter((i) => i.key.startsWith('keep-take')).every((i) => i.unavailable === 'REAPER is not running.')).toBe(true);
    const removeOne = registerTakesMenuSection({
      keymap: () => defaultKeymap(),
      passageOf: () => singleTakePassage(),
      show: () => {},
      keep: () => {},
      gate: () => ({ ok: true }),
    });
    const one = buildWordMenu(selection()).groups.flat();
    expect(one.some((i) => i.key.startsWith('keep-take'))).toBe(false);
    expect(one.some((i) => i.key === 'show-takes')).toBe(true);
    removeOne();
  });
});

describe('slots-for-hide-prep-and-split', () => {
  it('shows none with nothing registered, and a registered control in the footer in order', () => {
    mount();
    fireEvent.click(chip());
    expect(document.querySelector('[data-takes-footer]')).toBeNull();
    let removers: Array<() => void> = [];
    act(() => {
      removers = [
        registerTakeControl({ id: 'b', order: 20, render: () => <button type="button">Second</button> }),
        registerTakeControl({ id: 'a', order: 10, render: () => <button type="button">First</button> }),
        registerTakeControl({ id: 'none', order: 15, render: () => null }),
      ];
    });
    const footer = document.querySelector('[data-takes-footer]')!;
    expect([...footer.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['First', 'Second']);
    removers.forEach((r) => r());
  });
});

describe('opening the page', () => {
  it('calls no useTake, even with the suggestion showing', async () => {
    mount(unevenPassage());
    await flush();
    fireEvent.click(chip());
    await waitFor(() => expect(within(document.body).getAllByRole('button').length).toBeGreaterThan(0));
    expect(useTake).not.toHaveBeenCalled();
  });
});

describe('axe', () => {
  it('has no violations with the takes open', async () => {
    mount(partlyMeasuredPassage());
    await flush();
    fireEvent.click(chip());
    const result = await axe.run(document.body, { rules: { region: { enabled: false } } });
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });
});

describe('compare-the-takes-of-a-line', () => {
  /** The page marks a take as playing until it is told to end; `endPlay` is the take reaching its end. */
  const endPlay = () => fireEvent.click(document.querySelector('[data-end-play]')!);
  const openTakes = (passage: LinePassage = measuredPassage()) => {
    mount(passage);
    fireEvent.click(chip());
  };

  // R3ED-14: the compare row's selects are --control-height, so its buttons are too, not the 32 px small size beside a 36 px select.
  it('draws its buttons at the selects’ height', () => {
    openTakes();
    const row = document.querySelector<HTMLElement>('[data-compare]')!;
    expect(row.querySelector('[data-abplay]')!.className).toContain('min-h-[var(--button-height)]');
    expect(row.querySelector('[data-tall]')!.className).not.toContain('button-height-sm');
  });

  it('plays every take in order, and the two takes the narrator picks A then B', async () => {
    openTakes();
    const a = screen.getByRole('combobox', { name: 'First take to compare' }) as HTMLSelectElement;
    const b = screen.getByRole('combobox', { name: 'Second take to compare' }) as HTMLSelectElement;
    // The pickers start on the active take and the suggested one; neither is a keep.
    expect(a.value).toBe('t-7');
    expect(b.value).toBe('t-8');
    expect(document.querySelector('[data-take="t-7"]')!.textContent).not.toContain('Kept');

    fireEvent.click(screen.getByRole('button', { name: 'Play every take' }));
    expect(played).toEqual(['t-7.wav:12+8']);
    endPlay();
    await flush();
    endPlay();
    await flush();
    endPlay();
    await flush();
    expect(played).toEqual(['t-7.wav:12+8', 't-8.wav:12+8', 't-9.wav:12+8']);

    played.length = 0;
    fireEvent.change(a, { target: { value: 't-9' } });
    fireEvent.change(b, { target: { value: 't-8' } });
    fireEvent.click(screen.getByRole('button', { name: 'A then B' }));
    expect(played).toEqual(['t-9.wav:12+8']);
    endPlay();
    await flush();
    expect(played).toEqual(['t-9.wav:12+8', 't-8.wav:12+8']);
    endPlay();
    await flush();
    expect(played).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Stop comparing' })).toBeNull();
  });

  it('the pickers default to the kept take and the suggested one, and the same take twice is refused with a reason', async () => {
    mount();
    await flush();
    fireEvent.click(chip());
    fireEvent.click(screen.getByRole('button', { name: 'Keep T-9' }));
    await flush();
    const a = screen.getByRole('combobox', { name: 'First take to compare' }) as HTMLSelectElement;
    expect(a.value).toBe('t-9');
    fireEvent.change(screen.getByRole('combobox', { name: 'Second take to compare' }), { target: { value: 't-9' } });
    expect(screen.getByRole('button', { name: 'A then B' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: 'A then B' }).getAttribute('aria-description')).toBe('Pick two different takes.');
  });

  it('shows the level note when the two takes were recorded at different levels', () => {
    openTakes(unevenPassage());
    expect(screen.getByRole('button', { name: 'A then B' }).getAttribute('aria-description')).toMatch(/3\.0 dB apart/);
  });

  it('Stop and Escape stop the comparison, and a DAW that cannot play a take says why', async () => {
    openTakes();
    fireEvent.click(screen.getByRole('button', { name: 'Play every take' }));
    expect(played).toEqual(['t-7.wav:12+8']);
    fireEvent.click(screen.getByRole('button', { name: 'Stop comparing' }));
    await flush();
    endPlay();
    await flush();
    expect(played).toEqual(['t-7.wav:12+8']);

    const ab = screen.getByRole('button', { name: 'A then B' });
    ab.focus();
    fireEvent.click(ab);
    expect(played).toHaveLength(2);
    // While it runs, the same button is its Stop, and keeps the keyboard.
    expect(screen.getByRole('button', { name: 'Stop comparing' })).toBe(ab);
    expect(document.activeElement).toBe(ab);
    fireEvent.keyDown(ab, { key: 'Escape' });
    await flush();
    expect(screen.queryByRole('button', { name: 'Stop comparing' })).toBeNull();
    endPlay();
    await flush();
    expect(played).toHaveLength(2);
  });

  it("turns Play every take into the run's one Stop, keeps the keyboard there, and stops nothing further (#4148)", async () => {
    openTakes();
    const every = screen.getByRole('button', { name: 'Play every take' });
    every.focus();
    fireEvent.click(every);
    const stop = screen.getByRole('button', { name: 'Stop comparing' });
    expect(stop).toBe(every);
    expect(document.activeElement).toBe(stop);
    fireEvent.click(stop);
    await flush();
    expect(screen.getByRole('button', { name: 'Play every take' })).toBe(every);
    endPlay();
    await flush();
    expect(played).toEqual(['t-7.wav:12+8']);
  });

  it('a take that cannot be heard is skipped by Play every take and refuses A then B with its reason', () => {
    const toast = vi.spyOn(overlay, 'toast');
    openTakes(partlyMeasuredPassage());
    fireEvent.click(screen.getByRole('button', { name: 'Play every take' }));
    endPlay();
    expect(played).toEqual(['t-7.wav:12+8', 't-8.wav:12+8']);
    endPlay();
    expect(played).toHaveLength(2);
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('T-9: This take cannot be heard.'), expect.anything());
    fireEvent.change(screen.getByRole('combobox', { name: 'Second take to compare' }), { target: { value: 't-9' } });
    expect(screen.getByRole('button', { name: 'A then B' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: 'A then B' }).getAttribute('aria-description')).toContain('This take cannot be heard.');
    toast.mockRestore();
  });
});

describe('take-rows-name-where-they-start-and-what-they-are', () => {
  const lines = (props: Partial<React.ComponentProps<typeof TakeLines>> = {}, passage: LinePassage = measuredPassage()) =>
    render(
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{ daw: createMockDawClient(DAW_SETUPS.reaper, { chapterIds: ['5'], candidateIds: [], findingIds: [] }) }}>
          <TakeLines passage={passage} onTake={null} keptId={null} playingId={null} gate={{ ok: true }} onKeep={() => {}} onPlay={() => {}} {...props} />
        </PortOverrides>
      </ApiProvider>,
    );
  const row = (id: string) => document.querySelector(`[data-take="${id}"]`) as HTMLElement;

  it('writes the start, the length and the source in the sub-line', () => {
    const passage = measuredPassage();
    passage.takes[0] = { ...passage.takes[0]!, start: 72 };
    lines({ sourceLabel: 'REAPER take' }, passage);
    expect(row('t-7').textContent).toContain('00:01:12.000 · 0:08 long · REAPER take');
    expect(row('t-8').textContent).not.toContain('00:01:12.000');
  });
  it('names the first read of a stack and calls a hidden take Hidden, not Muted', () => {
    lines({ firstReadId: 't-7', hiddenIds: ['t-9'] });
    expect(row('t-7').textContent).toContain('First read');
    expect(row('t-8').textContent).not.toContain('First read');
    expect(row('t-9').textContent).toContain('Hidden');
    expect(row('t-8').textContent).toContain('Muted');
  });
  it('says in the takes that the take reads the line twice, and where the second read starts', () => {
    lines({ duplicateAt: 65 });
    expect(document.querySelector('[data-dupnote]')?.textContent).toBe('This take reads the line twice. The second read starts at 00:01:05.000.');
  });
  it('has no duplicate note when the line is read once', () => {
    lines();
    expect(document.querySelector('[data-dupnote]')).toBeNull();
  });
});

describe('a-take-that-plays-shows-where-it-is', () => {
  it('fills the take’s own bar and says the time, for the take that plays and no other (#4083)', () => {
    const passage = measuredPassage();
    const id = passage.takes[0]!.id;
    render(
      <TakeLines
        passage={passage}
        onTake={null}
        keptId={null}
        playingId={id}
        played={{ seconds: 6, of: 60 }}
        gate={{ ok: true }}
        onKeep={vi.fn()}
        onPlay={vi.fn()}
      />,
    );
    const bars = screen.getAllByRole('progressbar');
    expect(bars).toHaveLength(1);
    expect(bars[0]!.getAttribute('aria-valuenow')).toBe('10');
    expect(bars[0]!.getAttribute('aria-valuetext')).toBe('0:06 of 1:00');
    expect(document.querySelector(`[data-take="${id}"]`)!.textContent).toContain('at 0:06 of 1:00');
    expect(document.querySelectorAll('[data-take-played]')).toHaveLength(1);
  });
});

describe('a-take-that-plays-says-when-only-its-first-part-does', () => {
  it('says "of the first 1:00" for a take longer than what plays, and just the length otherwise', () => {
    const passage = measuredPassage();
    const long = { ...passage, takes: passage.takes.map((t, i) => (i === 0 ? { ...t, sourceLength: 612 } : t)) };
    const id = long.takes[0]!.id;
    const props = { onTake: null, keptId: null, playingId: id, gate: { ok: true as const }, onKeep: vi.fn(), onPlay: vi.fn() };
    const view = render(<TakeLines passage={long} {...props} played={{ seconds: 16, of: 60 }} />);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe('0:16 of the first 1:00');
    expect(document.querySelector(`[data-take="${id}"]`)!.textContent).toContain('at 0:16 of the first 1:00');
    view.rerender(<TakeLines passage={long} {...props} played={{ seconds: 16, of: 612 }} />);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe('0:16 of 10:12');
  });
});
