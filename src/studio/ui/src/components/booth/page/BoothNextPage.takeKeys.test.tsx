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
import type { NarrationApi } from '../../../types';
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
        it(`${key.code} ${where}: ${name} closes and the take starts once, and the next press stops it`, async () => {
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
          await waitFor(() => expect(recordStart).toHaveBeenCalledTimes(1));
          await waitFor(() => expect(openPopups()).toHaveLength(0));
          await pressOn(document.body, key);
          await waitFor(() => expect(recordStop).toHaveBeenCalledTimes(1));
          expect(recordStart).toHaveBeenCalledTimes(1);
        });
      }
    }
  }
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
