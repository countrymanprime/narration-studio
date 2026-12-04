// @vitest-environment jsdom
// The pick line of a Booth list is drawn from the narrator's keymap, as the page draws it (B33): where Enter is a take key it says Shift+Enter picks and Enter starts a take; where it is not (a keymap
// with only F8) Enter picks, and the line does not say a take starts. The chapter list is opened in the real page under both keymaps.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import { createOverlayService } from '../../../overlay/overlayService';
import { dawFor, newJournal, pageApi, BoothHost } from './testPage';
import { forgetAppTake } from '../record/useRecordControl';
import type { NarrationApi } from '../../../types';
import { BoothNextPage } from './BoothNextPage';

beforeEach(() => forgetAppTake());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
});

const withBindings = (bindings: Record<string, string[]>): Partial<NarrationApi> => ({
  settingsForScope: async () => ({
    Keymap: [
      {
        key: 'overrides',
        label: 'Keyboard shortcut overrides',
        kind: 'text',
        choices: [],
        value: '',
        isSet: false,
        effectiveValue: JSON.stringify({ version: 1, bindings }),
        effectiveSource: 'repo default',
      },
    ],
  }),
});

async function openChapterList(api: Partial<NarrationApi>): Promise<HTMLElement> {
  render(
    <BoothHost
      api={pageApi({ passageMapRecordRun: async () => {}, teleprompterStop: async () => {}, ...api } as Partial<NarrationApi>)}
      daw={dawFor('reaper')}
      journal={newJournal()}
      overlay={createOverlayService()}
    >
      <BoothNextPage hasManuscript navigate={vi.fn()} />
    </BoothHost>,
  );
  await screen.findByText('Nobody', { exact: false });
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
  await userEvent.click(screen.getByRole('button', { name: /Change chapter/ }));
  const menu = await screen.findByRole('menu');
  return document.getElementById(menu.getAttribute('aria-describedby') ?? 'none') as HTMLElement;
}

describe("the chapter list's pick line under the narrator's keymap", () => {
  it('default keys: Shift+Enter chooses and Enter starts a take', async () => {
    const hint = await openChapterList({});
    expect(hint.textContent).toContain('Chooses the highlighted chapter; Enter starts a take');
    expect(hint.querySelector('[aria-label*="Shift"]')).not.toBeNull();
  });

  it('F8 only: Enter picks, and the line says no take starts on it', async () => {
    const hint = await openChapterList(withBindings({ 'reading.toggle': ['F8'] }));
    await waitFor(() => expect(hint.textContent).toContain('Chooses the highlighted chapter'));
    expect(hint.textContent).not.toContain('Enter starts a take');
    expect(hint.querySelector('[aria-label*="Shift"]')).toBeNull();
  });
});

// The keymap reaches every place the page draws a take key (RC4, TK2-TK5): Record's tooltip and the lines in Text settings and Record options are drawn from `reading.toggle` as the page reads it.
async function renderPageWith(api: Partial<NarrationApi>) {
  render(
    <BoothHost
      api={pageApi({ passageMapRecordRun: async () => {}, teleprompterStop: async () => {}, ...api } as Partial<NarrationApi>)}
      daw={dawFor('reaper')}
      journal={newJournal()}
      overlay={createOverlayService()}
    >
      <BoothNextPage hasManuscript navigate={vi.fn()} />
    </BoothHost>,
  );
  await screen.findByText('Nobody', { exact: false });
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
}

describe("the page draws the narrator's take keys (RC4, TK2-TK5)", () => {
  it('F8 only: Record names F8 on its tooltip, and Text settings and Record options say F8 still starts the take', async () => {
    await renderPageWith(withBindings({ 'reading.toggle': ['F8'] }));
    await waitFor(async () => {
      await userEvent.hover(screen.getByRole('button', { name: /^Record$/ }));
      expect((await screen.findByRole('tooltip')).textContent).toBe('Record (F8)');
    });
    await userEvent.unhover(screen.getByRole('button', { name: /^Record$/ }));
    for (const name of ['Text settings', 'Record options']) {
      await userEvent.click(screen.getByRole('button', { name }));
      const popup = await screen.findByRole('dialog', { name });
      await waitFor(() => {
        expect(popup.textContent).toContain('Still starts or stops the take');
        expect(popup.querySelector('[aria-label*="F8"]') ?? popup.textContent?.includes('F8')).toBeTruthy();
        expect(popup.textContent).not.toContain('Num Enter');
      });
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog', { name })).toBeNull());
    }
  });

  it('default keys: Record names Space, Enter and Num Enter on its tooltip', async () => {
    await renderPageWith({});
    await userEvent.hover(screen.getByRole('button', { name: /^Record$/ }));
    expect((await screen.findByRole('tooltip')).textContent).toBe('Record (Space or Enter or Num Enter)');
  });
});
