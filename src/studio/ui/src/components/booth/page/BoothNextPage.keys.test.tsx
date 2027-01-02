// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOverlayService } from '../../../overlay/overlayService';
import { HOLD_ALT_MS } from '../../../input/useKeysShown';
import { forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

// #5144: "keys where they act". The key strip is gone; holding Alt, or the Keys button, shows each key by what it does.

afterEach(() => {
  cleanup();
  forgetAppTake();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

async function booth(bindings?: Record<string, string[]>) {
  const api = pageApi({ passageMapRecordRun: async () => [], teleprompterStop: async () => {} } as never);
  if (bindings) {
    // The narrator's own keys, as Settings saves them.
    const read = api.settingsForScope.bind(api);
    api.settingsForScope = async (scope) => {
      const all = await read(scope);
      return { ...all, Keymap: (all.Keymap ?? []).map((field) => ({ ...field, effectiveValue: JSON.stringify({ version: 1, bindings }) })) };
    };
  }
  const daw = dawFor('reaper');
  const recordStart = vi.spyOn(daw, 'recordStart');
  const navigate = vi.fn();
  render(
    <BoothHost api={api} daw={daw} journal={newJournal()} overlay={createOverlayService()}>
      <BoothNextPage hasManuscript navigate={navigate} />
    </BoothHost>,
  );
  await screen.findByText('Nobody', { exact: false });
  await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
  const down = async (init: KeyboardEventInit) => {
    skipStartGuard();
    await act(async () => void fireEvent.keyDown(document.body, init));
  };
  const up = async (init: KeyboardEventInit) => act(async () => void fireEvent.keyUp(document.body, init));
  const holdAlt = async () => {
    await down({ key: 'Alt', code: 'AltLeft', altKey: true });
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, HOLD_ALT_MS + 50))));
  };
  const letGoOfAlt = () => up({ key: 'Alt', code: 'AltLeft' });
  const layer = () => document.querySelector('[data-keys-layer]');
  const keys = () => screen.getByRole('button', { name: 'Keys' });
  const clickKeys = () => act(async () => void fireEvent.click(keys()));
  const current = () => document.querySelector('[data-booth-text] [data-state="cur"]')?.getAttribute('data-unit');
  return { navigate, recordStart, down, holdAlt, letGoOfAlt, layer, keys, clickKeys, current };
}

describe('keys where they act (#5144)', () => {
  it('has no strip; holding Alt shows the labels and letting go takes them away', async () => {
    const page = await booth();
    expect(screen.queryByRole('note', { name: 'Keyboard shortcuts' })).toBeNull();
    await page.holdAlt();
    expect(page.layer()?.textContent).toContain('Next phrase');
    await page.letGoOfAlt();
    expect(page.layer()).toBeNull();
  });

  it("a quick Alt chord shows nothing and is still the app's own key", async () => {
    const page = await booth();
    await page.down({ key: 'Alt', code: 'AltLeft', altKey: true });
    await page.down({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true });
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, HOLD_ALT_MS + 50))));
    expect(page.layer()).toBeNull();
  });

  it('a shown key does what its label says with Alt still down', async () => {
    const page = await booth();
    const before = page.current();
    await page.holdAlt();
    await page.down({ key: 'ArrowDown', code: 'ArrowDown', altKey: true });
    expect(page.current()).not.toBe(before);
  });

  it('a take key with Alt down starts the take at once, and the keys and their button go', async () => {
    const page = await booth();
    await page.holdAlt();
    await page.down({ key: ' ', code: 'Space', altKey: true });
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(page.layer()).toBeNull());
    // Unseen and out of reach (`invisible`), keeping its room.
    expect(page.keys().closest('.invisible')).not.toBeNull();
    await page.holdAlt();
    expect(page.layer()).toBeNull();
  });

  it('a click keeps them; the first Esc only closes them', async () => {
    const page = await booth();
    await page.clickKeys();
    expect(page.keys().getAttribute('aria-pressed')).toBe('true');
    expect(page.layer()).not.toBeNull();
    await page.down({ key: 'Escape', code: 'Escape' });
    expect(page.layer()).toBeNull();
    expect(page.navigate).not.toHaveBeenCalled();
    await page.down({ key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith('/script'));
  });

  it('a dialog over the page closes them', async () => {
    const page = await booth();
    await page.clickKeys();
    await act(async () => {
      document.body.insertAdjacentHTML('beforeend', '<div id="over" role="dialog"></div>');
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(page.layer()).toBeNull();
    document.getElementById('over')!.remove();
  });

  it('says them to a screen reader, and names what Esc does while they are kept', async () => {
    const page = await booth();
    await page.clickKeys();
    await waitFor(() => expect(screen.getByText(/^Keys shown\. Escape closes them\./)).toBeTruthy());
    expect(page.layer()?.textContent).toContain('Hide keys');
    await page.down({ key: 'Escape', code: 'Escape' });
    expect(screen.getByText('Keys hidden.')).toBeTruthy();
  });

  it('names Exit, not "Hide keys", while Alt holds them', async () => {
    const page = await booth();
    await page.holdAlt();
    expect(page.layer()?.textContent).toContain('Exit to Script');
    await page.letGoOfAlt();
  });

  it('hands the keyboard to the text when what held it goes with the layer', async () => {
    const page = await booth();
    await page.clickKeys();
    const top = () => screen.getByRole('button', { name: 'Back to top' });
    for (const held of [() => screen.getByRole('button', { name: /All shortcuts/ }), top]) {
      act(() => held().focus());
      await page.down({ key: 'Escape', code: 'Escape' });
      expect(document.activeElement).toBe(document.querySelector('[data-booth-text]'));
      await page.clickKeys();
    }
    act(() => top().focus());
    await act(async () => void fireEvent.click(top()));
    expect(document.activeElement).toBe(document.querySelector('[data-booth-text]'));
  });

  it('a take started with the keyboard on Keys leaves it on the text, and the button keeps its room unseen', async () => {
    const page = await booth();
    act(() => page.keys().focus());
    await page.down({ key: ' ', code: 'Space' });
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('[data-booth-text]')));
    expect(document.querySelector('[data-keys-button]')!.closest('.invisible')).not.toBeNull();
  });

  it('a held repeat of a shown key that does not repeat is still kept from the webview, as its Alt was pressed', async () => {
    const page = await booth();
    await page.holdAlt();
    await page.down({ key: 'Home', code: 'Home', altKey: true });
    // `false`: the event's default was prevented.
    expect(fireEvent.keyDown(document.body, { key: 'Home', code: 'Home', altKey: true, repeat: true })).toBe(false);
    await page.letGoOfAlt();
  });

  it('a key given to "Show or hide the keys" is named by the button', async () => {
    window.localStorage.clear();
    const page = await booth({ 'keys.toggle': ['F13'] });
    await waitFor(() => expect(page.keys().getAttribute('aria-keyshortcuts')).toBe('F13'));
  });
});
