// @vitest-environment jsdom
// A page's first-time guide over the browser mock host: shown once, closed by "Got it" or Esc, kept closed in the host's settings, and
// never lost to a failed read or save.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/ApiContext';
import { createMockApi } from '../api/mockApi';
import { mockGuides } from '../api/mockGuides';
import { COMMAND_CATALOG } from '../input/commands.catalog';
import { defaultKeymap } from '../input/keymap';
import { CommandRouter } from '../input/router';
import { overlay } from '../overlay/overlayService';
import type { NarrationApi } from '../types';
import { guideCards } from './guideCards';
import { PageGuide } from './PageGuide';
import { TIPS, type TipId } from './tips.catalog';

const keymap = defaultKeymap(COMMAND_CATALOG, false);

// jsdom lays nothing out: give every element a place, so the guide finds what it explains.
beforeEach(() => {
  mockGuides.closed = false;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 200, 40));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const mount = (api: NarrationApi, ready = true) =>
  render(
    <ApiProvider api={api}>
      <div data-booth-text="">
        <span data-current="">word</span>
      </div>
      <span data-keys-target="record">Record</span>
      <button type="button" data-keys-button="">
        Keys
      </button>
      <CommandRouter>
        <PageGuide id="guide.booth" ready={ready} keymap={keymap} />
      </CommandRouter>
    </ApiProvider>,
  );

const guide = () => screen.queryByRole('dialog', { name: 'Guide for this page' });
const seen = async (api: NarrationApi) => (await api.settingsForScope('global')).Tips?.find((field) => field.key === 'seen')?.effectiveValue;
const wait = () => new Promise((resolve) => setTimeout(resolve, 40));

describe('a page’s first-time guide', () => {
  it('explains the places with the narrator’s keys, and Got it closes it for good', async () => {
    const api = createMockApi();
    const first = mount(api);
    const dialog = await screen.findByRole('dialog', { name: 'Guide for this page' });
    for (const words of ['Record starts at this word.', 'Record and stop.', 'See the keys any time.']) expect(dialog.textContent).toContain(words);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(async () => expect(await seen(api)).toBe('guide.booth'));
    first.unmount();
    mount(api);
    await wait();
    expect(guide()).toBeNull();
  });

  it('counts Esc as seen', async () => {
    const api = createMockApi();
    mount(api);
    await screen.findByRole('dialog', { name: 'Guide for this page' });
    await userEvent.setup().keyboard('{Escape}');
    await waitFor(async () => expect(await seen(api)).toBe('guide.booth'));
  });

  it('waits until the page is ready', async () => {
    mount(createMockApi(), false);
    await wait();
    expect(guide()).toBeNull();
  });

  it('shows nothing when the host cannot say what was closed, rather than guess', async () => {
    mount({ ...createMockApi(), settingsForScope: () => Promise.reject(new Error('unreadable')) } as NarrationApi);
    await wait();
    expect(guide()).toBeNull();
  });

  it('comes back and says so when closing cannot be saved', async () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    mount({ ...createMockApi(), saveSettings: () => Promise.reject(new Error('disk is read-only')) } as NarrationApi);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('The guide could not be saved as read: disk is read-only', { tone: 'error' }));
    await waitFor(() => expect(guide()).toBeTruthy());
  });
});

describe('the guides’ cards', () => {
  it('end with the Keys button’s on every page', () => {
    for (const id of Object.keys(TIPS) as TipId[]) expect(guideCards(id, keymap).at(-1)?.lit).toEqual(['[data-keys-button]']);
  });

  it('leave out the sentence of a command with no key', () => {
    const { container } = render(<p>{guideCards('guide.proof', { ...keymap, 'proof.note.hear': [] })[0]!.text}</p>);
    expect(container.textContent).toContain('move between notes');
    expect(container.textContent).not.toContain('plays it');
  });
});
