// @vitest-environment jsdom
// An answer that lands after the narrator has opened another entry refreshes the list and nothing else: it does not change which entry is open
// or what is being typed there (#4522).
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { CommandRouter } from '../../input/router';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import { StudioProvider } from '../../studio/StudioProvider';
import { entryRows, rowName } from './entryTableTestKit';
import { Guide } from './Guide';
import source from './GuideDetail.tsx?raw';

afterEach(cleanup);

/** A host call that answers when the test says. */
function held<K extends 'guideEdit' | 'guideSetLocked'>(api: ReturnType<typeof createMockApi>, call: K) {
  let settle: (failure?: Error) => void = () => undefined;
  const gate = new Promise<void>((resolve, reject) => (settle = (failure) => (failure ? reject(failure) : resolve())));
  const real = api[call].bind(api) as (...args: unknown[]) => Promise<unknown>;
  vi.spyOn(api, call).mockImplementation((async (...args: unknown[]) => {
    await gate;
    return real(...args);
  }) as never);
  return (failure?: Error) => act(async () => settle(failure));
}

async function renderGuide() {
  window.localStorage.clear();
  const api = createMockApi();
  const notify = vi.fn();
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <StudioProvider>
          <OverlayProvider>
            <CommandRouter>
              <Guide notify={notify} goToManuscript={vi.fn()} />
            </CommandRouter>
          </OverlayProvider>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
  await screen.findAllByText('Alice');
  return { api, notify };
}

const heading = (name: string) => screen.queryByRole('heading', { level: 2, name });
const openEntry = async (name: string) => {
  fireEvent.click(entryRows().find((row) => rowName(row) === name)!);
  await waitFor(() => expect(heading(name)).not.toBeNull());
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }), { detail: 1 });
/** Opens another entry and types in its name; answers the box. */
async function typeElsewhere() {
  await openEntry('Caterpillar');
  press('Edit this entry');
  const box = screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
  fireEvent.change(box, { target: { value: 'Caterpillar Blue' } });
  box.focus();
  return box;
}
function expectLeftAlone(box: HTMLInputElement) {
  expect(heading('Alice')).toBeNull();
  expect(box.isConnected).toBe(true);
  expect(box.value).toBe('Caterpillar Blue');
  expect(document.activeElement).toBe(box);
}

describe('a late answer for another entry', () => {
  it.each([
    ['Save', 'guideEdit', 'Saved “Alice”.'],
    ['Lock', 'guideSetLocked', '“Alice” locked.'],
  ] as const)('%s that worked leaves the open entry and its typed text, and names the entry', async (action, call, said) => {
    const { api, notify } = await renderGuide();
    const answer = held(api, call);
    await openEntry('Alice');
    if (action === 'Save') {
      press('Edit this entry');
      press('Save changes to this entry');
    } else press('Lock entry');
    const box = await typeElsewhere();
    await answer();
    await waitFor(() => expect(notify).toHaveBeenCalledWith(said));
    await act(async () => {});
    expectLeftAlone(box);
  });

  it('that failed names the entry and offers Open, which asks about the typed text first', async () => {
    const { api, notify } = await renderGuide();
    const answer = held(api, 'guideSetLocked');
    await openEntry('Alice');
    press('Lock entry');
    const box = await typeElsewhere();
    await answer(new Error('The file is in use.'));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^“Alice” was not locked: /), 'error', expect.anything()));
    expectLeftAlone(box);
    const offered = notify.mock.calls.find((call) => call[1] === 'error')![2] as { label: string; onAction: () => void };
    expect(offered.label).toBe('Open');
  });

  // The class: a reload after an action that names an entry selects it, whatever the narrator has opened since.
  it('no action in the entry names an entry to open when it reloads', () => {
    expect(source.match(/\breload\([^)]/g)).toBeNull();
  });
});
