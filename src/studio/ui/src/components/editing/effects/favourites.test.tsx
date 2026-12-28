// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { overlay } from '../../../overlay/overlayService';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import type { FxList } from '../../../ports/daw';
import type { NarrationApi } from '../../../types';
import { AddEffect } from './AddEffect';
import { favouritesFirst, parseFavourites, toggledFavourites } from './favourites';
import { QUIET_MS } from '../../../quietWindow';
import { useFxFavourites } from './useFxFavourites';
import { installTestClock } from '../../../test/fakeClock';

afterEach(cleanup);

const LIST: FxList = { source: 'Your FX chains', choices: ['Air.RfxChain', 'Podcast Voice.RfxChain', 'Warm.RfxChain'].map((name) => ({ id: name, name })) };

describe('favourite effects', () => {
  it('parses the stored comma list, trimmed and without blanks', () => {
    expect(parseFavourites('')).toEqual([]);
    expect(parseFavourites(' Warm.RfxChain , ,Air.RfxChain\n')).toEqual(['Warm.RfxChain', 'Air.RfxChain']);
  });

  it('puts the favourites first in the list own order and leaves the rest where they were', () => {
    const ordered = favouritesFirst(LIST, ['warm.rfxchain', 'Air.RfxChain']);
    expect(ordered.choices.map((c) => c.name)).toEqual(['Air.RfxChain', 'Warm.RfxChain', 'Podcast Voice.RfxChain']);
    expect(ordered.source).toBe(LIST.source);
  });

  it('keeps the list as it is when nothing is a favourite, and ignores a favourite the DAW no longer lists', () => {
    expect(favouritesFirst(LIST, [])).toBe(LIST);
    expect(favouritesFirst(LIST, ['Gone.RfxChain']).choices.map((c) => c.name)).toEqual(LIST.choices.map((c) => c.name));
  });

  it('toggles a name on and off, matching without regard to case', () => {
    expect(toggledFavourites(['Air.RfxChain'], 'Warm.RfxChain')).toEqual(['Air.RfxChain', 'Warm.RfxChain']);
    expect(toggledFavourites(['Air.RfxChain', 'Warm.RfxChain'], 'air.rfxchain')).toEqual(['Warm.RfxChain']);
  });
});

function withApi(over: Partial<NarrationApi>) {
  const api = createMockApi(over as Partial<NarrationApi>);
  return ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
}
const stored = (value: string) =>
  ({
    settingsForScope: async () => ({
      DAW: [
        {
          key: 'fx_favourites',
          label: 'Favourite effects',
          kind: 'tags',
          choices: [],
          value,
          isSet: value !== '',
          effectiveValue: value,
          effectiveSource: 'user',
        },
      ],
    }),
  }) as Partial<NarrationApi>;

describe('useFxFavourites', () => {
  it('reads the computer-wide list and saves a toggle at the global layer, then reads it back', async () => {
    let value = 'Air.RfxChain';
    const save = vi.fn(async (_tool: string, _scope: string, values: Record<string, string>) => {
      value = values.fx_favourites ?? value;
    });
    const wrapper = withApi({
      saveSettings: save as unknown as NarrationApi['saveSettings'],
      settingsForScope: async () => ({
        DAW: [
          { key: 'fx_favourites', label: 'Favourite effects', kind: 'tags', choices: [], value, isSet: true, effectiveValue: value, effectiveSource: 'user' },
        ],
      }),
    } as Partial<NarrationApi>);
    const { result } = renderHook(() => useFxFavourites(), { wrapper });
    await waitFor(() => expect(result.current.names).toEqual(['Air.RfxChain']));
    act(() => result.current.toggle('Warm.RfxChain'));
    await waitFor(() => expect(save).toHaveBeenCalledWith('DAW', 'global', { fx_favourites: 'Air.RfxChain,Warm.RfxChain' }));
    await waitFor(() => expect(result.current.names).toEqual(['Air.RfxChain', 'Warm.RfxChain']));
  });

  // qa-breaker: a double click stars a chain, the list moves it to the top, and the second click lands on the chain that moved under the pointer.
  it('a second press within the quiet window is a double press and changes nothing', async () => {
    const save = vi.fn(async () => {});
    const wrapper = withApi({
      saveSettings: save as unknown as NarrationApi['saveSettings'],
      settingsForScope: async () => ({
        DAW: [
          {
            key: 'fx_favourites',
            label: 'Favourite effects',
            kind: 'tags',
            choices: [],
            value: '',
            isSet: false,
            effectiveValue: '',
            effectiveSource: 'default',
          },
        ],
      }),
    } as Partial<NarrationApi>);
    const { result } = renderHook(() => useFxFavourites(), { wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => {
      result.current.toggle('Warm.RfxChain');
      result.current.toggle('Air.RfxChain');
    });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith('DAW', 'global', { fx_favourites: 'Warm.RfxChain' });
  });

  it('a press just outside the quiet window is a new press', async () => {
    installTestClock();
    try {
      const save = vi.fn(async () => {});
      const wrapper = withApi({
        saveSettings: save as unknown as NarrationApi['saveSettings'],
        settingsForScope: async () => ({
          DAW: [
            {
              key: 'fx_favourites',
              label: 'Favourite effects',
              kind: 'tags',
              choices: [],
              value: '',
              isSet: false,
              effectiveValue: '',
              effectiveSource: 'default',
            },
          ],
        }),
      } as Partial<NarrationApi>);
      const { result } = renderHook(() => useFxFavourites(), { wrapper });
      await waitFor(() => expect(result.current.ready).toBe(true));
      act(() => result.current.toggle('Warm.RfxChain'));
      await act(async () => vi.advanceTimersByTime(QUIET_MS - 1));
      act(() => result.current.toggle('Air.RfxChain'));
      expect(save).toHaveBeenCalledTimes(1);
      await act(async () => vi.advanceTimersByTime(1));
      act(() => result.current.toggle('Air.RfxChain'));
      await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it('says why when the setting cannot be read or saved, and keeps the last list', async () => {
    const wrapper = withApi({
      ...stored('Air.RfxChain'),
      saveSettings: async () => {
        throw new Error('The settings file is read-only.');
      },
    } as Partial<NarrationApi>);
    const { result } = renderHook(() => useFxFavourites(), { wrapper });
    await waitFor(() => expect(result.current.names).toEqual(['Air.RfxChain']));
    act(() => result.current.toggle('Warm.RfxChain'));
    await waitFor(() => expect(result.current.error).toContain('read-only'));
    expect(result.current.names).toEqual(['Air.RfxChain']);
  });

  it('refuses a name with a comma, which the stored list could not keep whole', async () => {
    const save = vi.fn(async () => undefined);
    const wrapper = withApi({ ...stored(''), saveSettings: save as unknown as NarrationApi['saveSettings'] } as Partial<NarrationApi>);
    const { result } = renderHook(() => useFxFavourites(), { wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.toggle('Vocals, bright.RfxChain'));
    expect(result.current.error).toContain('comma');
    expect(save).not.toHaveBeenCalled();
  });
});

describe('the Effects tab favourites', () => {
  it('stars each listed chain, shows which are favourites, and toggles one by name', () => {
    const toggle = vi.fn();
    render(<AddEffect hasSelection reason="" impact={null} list={LIST} onAdd={vi.fn()} favourites={{ names: ['Warm.RfxChain'], toggle, error: '' }} />);
    const group = screen.getByRole('group', { name: LIST.source });
    expect(within(group).getByRole('button', { name: 'Favourite Warm.RfxChain' }).getAttribute('aria-pressed')).toBe('true');
    const air = within(group).getByRole('button', { name: 'Favourite Air.RfxChain' });
    expect(air.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(air);
    expect(toggle).toHaveBeenCalledWith('Air.RfxChain');
  });

  // Alignment audit XED-16, R3ED-18: the list's source is a section label, each row is the name then its Favourite, 8 px apart.
  it('labels the list like a section and puts each chain’s name before its Favourite', () => {
    render(<AddEffect hasSelection reason="" impact={null} list={LIST} onAdd={vi.fn()} favourites={{ names: [], toggle: vi.fn(), error: '' }} />);
    const group = screen.getByRole('group', { name: LIST.source });
    const items = within(group).getAllByRole('listitem');
    for (const item of items) expect(item.lastElementChild!.querySelector('button')).toBeTruthy();
    expect(items[0].parentElement!.className).toContain('gap-2');
    expect(within(group).getByText(LIST.source).className).toMatch(/uppercase/);
    expect(screen.queryByText(/›/)).toBeNull();
  });

  it('says a settings problem in a toast, not under the list, and holds the stars while the list was never read', () => {
    const toast = vi.spyOn(overlay, 'toast');
    const toggle = vi.fn();
    render(
      <AddEffect
        hasSelection
        reason=""
        impact={null}
        list={LIST}
        onAdd={vi.fn()}
        favourites={{ names: [], toggle, error: 'The settings file cannot be opened.', retry: vi.fn() }}
      />,
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(toast).toHaveBeenCalledWith('The settings file cannot be opened.', expect.objectContaining({ tone: 'error' }));
    const star = screen.getAllByRole('button', { name: /^Favourite / })[0]!;
    expect(star.getAttribute('aria-description')).toBe('The favourites could not be read.');
    fireEvent.click(star);
    expect(toggle).not.toHaveBeenCalled();
    toast.mockRestore();
  });

  it('has no stars when the page gives no favourites', () => {
    render(<AddEffect hasSelection reason="" impact={null} list={LIST} onAdd={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^Favourite / })).toBeNull();
  });
});
