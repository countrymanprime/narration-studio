// @vitest-environment jsdom
// The take keys beat focus (#4175, `takeKeys.ts`): with the Booth rendered, every popup it can open is opened, and Enter, the numpad's Enter and Space each start the take exactly once and
// close the popup, from the control that has focus in it and from the trigger it returns focus to. A popup nobody has added to the table fails the discovery test first.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import { createOverlayService } from '../../../overlay/overlayService';
import { createMockDawClient, type DawClient } from '../../../ports/daw';
import { DAW_SETUPS } from '../../../fixtures/daw';
import type { DawProjectState, DawTransport } from '../../../api/contracts/daw';
import type { NarrationApi, TeleprompterState } from '../../../types';
import { resetPickHold } from '../../../input/pickHold';
import { pageTookFocusFrom } from '../../primitives/focusReturn';
import { forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

beforeEach(() => forgetAppTake());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
});

function renderPage(api: Partial<NarrationApi> = {}, daw: DawClient = dawFor('reaper')) {
  const recordStart = vi.spyOn(daw, 'recordStart');
  const recordStop = vi.spyOn(daw, 'recordStop');
  render(
    <BoothHost
      api={pageApi({ passageMapRecordRun: async () => {}, teleprompterStop: async () => {}, ...api } as Partial<NarrationApi>)}
      daw={daw}
      journal={newJournal()}
      overlay={createOverlayService()}
    >
      <BoothNextPage hasManuscript navigate={vi.fn()} />
    </BoothHost>,
  );
  return { recordStart, recordStop, daw };
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const ready = async () => {
  await screen.findByText('Nobody', { exact: false });
  await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
};
const KEYS = [
  { key: 'Enter', code: 'Enter' },
  { key: 'Enter', code: 'NumpadEnter' },
  { key: ' ', code: 'Space' },
] as const;
const pressOn = async (target: Element, { key, code }: (typeof KEYS)[number], init: KeyboardEventInit = {}) => {
  skipStartGuard();
  await act(async () => void fireEvent.keyDown(target, { key, code, ...init }));
  await settle();
};
const POPUP = '[role="menu"], [role="dialog"][data-popover-popup], [data-slide-over]';
const openPopups = () => Array.from(document.querySelectorAll(POPUP)).filter((popup) => !popup.closest('[data-ending-style], [hidden], [inert]'));

/** Every control of the page that opens a popup, by its accessible name: what the sweep opens. A new one is a failure here until it is added to `TRIGGERS` below. */
const discoveredTriggers = (): string[] =>
  Array.from(document.querySelectorAll('[aria-haspopup]'))
    .filter((trigger) => !(trigger as HTMLButtonElement).disabled)
    .map((trigger) => trigger.getAttribute('aria-label') ?? trigger.textContent?.trim() ?? '')
    .sort();

// The popups the Booth opens from a button of its own, by the start of the button's name. A popup the narrator opens another way (the right-click menu, the engine chip's panel, the speaker and
// voice lists, the jump menu) is swept by `tests/visual/booth-take-keys.spec.ts`, which needs the real popups' timing.
const TRIGGERS = ['Chapter', 'Record options', 'Text settings'];

describe('the Booth: every popup is covered by the take-key sweep', () => {
  it('lists every popup trigger of the page in TRIGGERS', async () => {
    renderPage();
    await ready();
    const found = discoveredTriggers().map((name) => TRIGGERS.find((known) => name.startsWith(known)) ?? name);
    expect(found, 'a popup trigger that is not in TRIGGERS has no take-key test: add it').toEqual([...TRIGGERS].sort());
  });
});

describe('a take key beats an open popup and the control it left focused (#4175)', () => {
  const triggerOf = (name: string): HTMLElement => {
    const trigger = Array.from(document.querySelectorAll<HTMLElement>('[aria-haspopup]')).find((candidate) =>
      (candidate.getAttribute('aria-label') ?? candidate.textContent ?? '').startsWith(name),
    );
    if (!trigger) throw new Error(`no trigger ${name}`);
    return trigger;
  };

  for (const name of TRIGGERS) {
    for (const where of ['inside the popup', 'on its trigger'] as const) {
      for (const key of KEYS) {
        // The chapter list is a picker and keeps Enter; Record options and Text settings are not, so every take key is the take there.
        const isSpace = key.code === 'Space' || name !== 'Chapter';
        const outcome = isSpace ? 'closes and the take starts once, and the next press stops it' : 'keeps the key: no take starts until it is closed (#4339)';
        it(`${key.code} ${where}: ${name} ${outcome}`, async () => {
          const { recordStart, recordStop } = renderPage();
          await ready();
          const trigger = triggerOf(name);
          await act(async () => void fireEvent.click(trigger));
          await waitFor(() => expect(openPopups().length).toBeGreaterThan(0));
          const inside =
            openPopups()[0].querySelector<HTMLElement>('button, [role="radio"], [role="menuitem"], [role="menuitemradio"], input') ??
            (openPopups()[0] as HTMLElement);
          const target = where === 'inside the popup' ? inside : trigger;
          target.focus();
          await pressOn(target, key);
          if (!isSpace) {
            expect(recordStart).not.toHaveBeenCalled();
            await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' }));
            await waitFor(() => expect(openPopups()).toHaveLength(0));
            // Past the double-press hold a pick arms (`PICK_HOLD_MS`).
            resetPickHold();
            await pressOn(document.activeElement ?? document.body, key);
          }
          await waitFor(() => expect(recordStart).toHaveBeenCalledTimes(1));
          await waitFor(() => expect(openPopups()).toHaveLength(0));
          // A popup the take key closed hands the page its focus, not its trigger, and not <body> (the next Tab would start at the skip link).
          if (isSpace) await waitFor(() => expect(document.activeElement?.tagName).toBe('MAIN'));
          await pressOn(document.body, key);
          await waitFor(() => expect(recordStop).toHaveBeenCalledTimes(1));
          expect(recordStart).toHaveBeenCalledTimes(1);
        });
      }
    }
  }
});

/** A host whose cold read starts and reports `running`, as the real one does. */
function runningHost() {
  let state = {
    phase: 'idle',
    message: '',
    engine: null,
    chapter: null,
    paused: false,
    coldRead: false,
    script: null,
    position: null,
  } as unknown as TeleprompterState;
  const listeners = new Set<(next: TeleprompterState) => void>();
  const teleprompterStop = vi.fn(async () => ({ status: 'stopped' as const }));
  const teleprompterStart = vi.fn(async (options: { coldRead?: boolean }) => {
    state = { ...state, phase: 'running', chapter: 'c1', engine: 'whisper', coldRead: Boolean(options.coldRead) } as TeleprompterState;
    listeners.forEach((listener) => listener(state));
    return { status: 'started' as const };
  });
  const api = {
    teleprompterStart,
    teleprompterStop,
    teleprompterState: async () => state,
    subscribeTeleprompterState: (listener: (next: TeleprompterState) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeTeleprompterEvent: () => () => {},
  } as unknown as Partial<NarrationApi>;
  return { api, teleprompterStart, teleprompterStop };
}
const main = () => document.getElementById('brec') as HTMLButtonElement;
const press = async () => {
  skipStartGuard();
  await act(async () => void fireEvent.click(main()));
  await settle();
};
const chooseCold = async () => {
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
  const group = await screen.findByRole('radiogroup', { name: 'Main button' });
  await act(async () => void fireEvent.click(within(group).getByRole('radio', { name: 'Cold read' })));
  await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' }));
  await waitFor(() => expect(screen.queryByRole('radiogroup', { name: 'Main button' })).toBeNull());
};

// A take key that stops is never delayed: the DAW or the listening is asked to stop before the key's handler returns (no claim, no frame in between).
describe('a take key that stops', () => {
  it('a key that stops the take is not delayed: the DAW is asked to stop before the key returns (Record)', async () => {
    const { recordStart, recordStop } = renderPage();
    await ready();
    await press();
    await waitFor(() => expect(recordStart).toHaveBeenCalled());
    await waitFor(() => expect(main().textContent).toMatch(/Stop/));
    skipStartGuard();
    // No settle and no waitFor: a stop that waited on anything (a claim, a frame) would not have reached the DAW yet.
    fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
    expect(recordStop).toHaveBeenCalledTimes(1);
  });

  it('a key that stops a cold read is not delayed: the listening is asked to stop before the key returns (Cold read)', async () => {
    const { api, teleprompterStop } = runningHost();
    renderPage(api);
    await ready();
    await chooseCold();
    await press();
    await screen.findByText('Mic on · cold read');
    skipStartGuard();
    fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
    expect(teleprompterStop).toHaveBeenCalledTimes(1);
  });

  it('a key with a take the DAW started and no listening session stops it (Cold read)', async () => {
    // The take is the DAW's (no listening session follows it: the host refuses one), so `recording` is true while the session is not active.
    let recording = false;
    const listeners = new Set<(next: DawTransport) => void>();
    const base = dawFor('reaper');
    const daw = {
      ...base,
      subscribeTransport: (listener: (next: DawTransport) => void) => (listeners.add(listener), () => void listeners.delete(listener)),
      projectState: async (): Promise<DawProjectState> => ({
        savedAt: null,
        unsavedChanges: false,
        playState: recording ? 'recording' : 'stopped',
        playPosition: 3,
      }),
    } as DawClient;
    const teleprompterStart = vi.fn(async (_options: { coldRead?: boolean }) => ({ status: 'refused' as const }));
    const { recordStart } = renderPage(
      {
        teleprompterStart,
        readAloudReaperState: async () => ({
          status: recording ? 'recording_here' : 'ready',
          message: '',
          trackGuid: '{T}',
          armedCount: 1,
          playing: recording,
          recording,
        }),
        bootstrap: async () => ({ ...(await pageApi().bootstrap()), dawFileLinked: true, dawReachable: true, dawProjectMatches: true }),
      } as unknown as Partial<NarrationApi>,
      daw,
    );
    await ready();
    await chooseCold();
    await act(async () => {
      recording = true;
      listeners.forEach((listener) => listener({ playing: true, recording: true, position: 3 }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => expect(main().textContent).toMatch(/Stop/));
    skipStartGuard();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' }));
    await settle();
    // The key neither starts a take nor a cold read over the DAW's own take: it is a stop.
    expect(recordStart).not.toHaveBeenCalled();
    expect(teleprompterStart.mock.calls.some(([options]) => options.coldRead === true)).toBe(false);
  });
});

// A popup that is already leaving when the take key arrives hands focus to the page, not to its trigger once its exit ends (`pageTakesFocusFromLeavingPopups`, #4181).
describe('a take key with a popup already leaving', () => {
  it.each(KEYS)('$code marks the leaving popup: the page has focus, not its trigger', async ({ key, code }) => {
    renderPage();
    await ready();
    const popup = document.createElement('div');
    popup.setAttribute('role', 'menu');
    popup.setAttribute('data-ending-style', '');
    document.body.append(popup);
    skipStartGuard();
    await act(async () => void fireEvent.keyDown(document.body, { key, code }));
    await settle();
    expect(pageTookFocusFrom(popup)).toBe(true);
    popup.remove();
  });

  // R before a take is Record, and during one it rolls again: both hand the page the focus (#4190, E1).
  // A start that is under way is refused, so R takes nothing from the popup that is leaving.
  it('R while a start is under way leaves the leaving popup unmarked', async () => {
    let hold = false;
    const { recordStart } = renderPage({ assetsList: async () => (hold ? new Promise<never>(() => {}) : { assets: [] }) } as unknown as Partial<NarrationApi>);
    await ready();
    hold = true;
    await press();
    expect(recordStart).not.toHaveBeenCalled();
    const popup = document.createElement('div');
    popup.setAttribute('role', 'menu');
    popup.setAttribute('data-ending-style', '');
    document.body.append(popup);
    skipStartGuard();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR' }));
    await settle();
    expect(pageTookFocusFrom(popup)).toBe(false);
    popup.remove();
  });

  it.each(['before', 'during'] as const)('R %s a take marks the leaving popup', async (when) => {
    const { recordStart } = renderPage();
    await ready();
    if (when === 'during') {
      await press();
      await waitFor(() => expect(recordStart).toHaveBeenCalled());
      await waitFor(() => expect(main().textContent).toMatch(/Stop/));
    }
    const popup = document.createElement('div');
    popup.setAttribute('role', 'menu');
    popup.setAttribute('data-ending-style', '');
    document.body.append(popup);
    skipStartGuard();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR' }));
    await settle();
    expect(pageTookFocusFrom(popup)).toBe(true);
    popup.remove();
  });
});

describe('what keeps the key', () => {
  it('a question is answered with Enter: the leave question beats nothing and starts nothing', async () => {
    const { recordStart } = renderPage();
    await ready();
    const question = document.createElement('div');
    question.setAttribute('role', 'alertdialog');
    const keep = document.createElement('button');
    keep.textContent = 'Keep recording';
    question.append(keep);
    document.body.append(question);
    keep.focus();
    await pressOn(keep, KEYS[0]);
    expect(recordStart).not.toHaveBeenCalled();
    question.remove();
  });

  it('Space types in a text field and starts nothing; Enter in it is the take', async () => {
    const { recordStart } = renderPage();
    await ready();
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    await pressOn(field, KEYS[2]);
    expect(recordStart).not.toHaveBeenCalled();
    await pressOn(field, KEYS[0]);
    await waitFor(() => expect(recordStart).toHaveBeenCalledTimes(1));
    field.remove();
  });

  it('Shift+Enter and Shift+Space are not the take: they press the focused control', async () => {
    const { recordStart } = renderPage();
    await ready();
    const caret = screen.getByRole('button', { name: 'Record options' });
    caret.focus();
    await pressOn(caret, KEYS[0], { shiftKey: true });
    await pressOn(caret, KEYS[2], { shiftKey: true });
    expect(recordStart).not.toHaveBeenCalled();
  });

  // #4200, #4339: with the chapter list open, a held Enter is the list's: it starts no take, and its repeats do not either.
  it('a held Enter with the chapter list open starts no take, its repeats neither', async () => {
    const { recordStart, recordStop } = renderPage();
    await ready();
    const trigger = document.querySelector<HTMLElement>('[aria-label^="Chapter:"]')!;
    const before = trigger.getAttribute('aria-label');
    await act(async () => void fireEvent.click(trigger));
    await waitFor(() => expect(openPopups().length).toBeGreaterThan(0));
    const item = openPopups()[0].querySelector<HTMLElement>('[role="menuitemradio"]')!;
    item.focus();
    await pressOn(item, KEYS[0]);
    await pressOn(document.body, KEYS[0], { repeat: true });
    await pressOn(document.body, KEYS[0], { repeat: true });
    await settle();
    expect(recordStart).not.toHaveBeenCalled();
    expect(recordStop).not.toHaveBeenCalled();
    expect(document.querySelector('[aria-label^="Chapter:"]')?.getAttribute('aria-label')).toBe(before);
  });

  it('a held Enter starts the take once: its repeats are taken and do nothing', async () => {
    const { recordStart, recordStop } = renderPage();
    await ready();
    await pressOn(document.body, KEYS[0]);
    await pressOn(document.body, KEYS[0], { repeat: true });
    await pressOn(document.body, KEYS[0], { repeat: true });
    await waitFor(() => expect(recordStart).toHaveBeenCalledTimes(1));
    expect(recordStop).not.toHaveBeenCalled();
  });
});

describe('no gating: a take key a Booth that cannot record still takes, and the page says why', () => {
  /** A DAW whose Record is off ("REAPER is not answering"): Record is gated. */
  function gatedDaw(): DawClient {
    const setup = DAW_SETUPS.reaper;
    const off = {
      level: 'supported' as const,
      available: false,
      reason: 'not_running' as const,
      message: 'REAPER is not answering. Check that REAPER is open, then try again.',
    };
    return createMockDawClient({ ...setup, capabilities: { ...setup.capabilities, record: off } } as typeof setup);
  }

  it('Enter on a focused button says the refusal and presses nothing', async () => {
    const { recordStart } = renderPage({}, gatedDaw());
    await screen.findByText('Nobody', { exact: false });
    const caret = screen.getByRole('button', { name: 'Record options' });
    caret.focus();
    await pressOn(caret, KEYS[0]);
    expect(recordStart).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Record options' })).toBeNull();
    await waitFor(() => expect(within(document.body).queryAllByText(/REAPER is not answering/).length).toBeGreaterThan(0));
  });
});
