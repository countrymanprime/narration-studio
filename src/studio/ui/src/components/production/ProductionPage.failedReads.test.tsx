// @vitest-environment jsdom
// #3850: Production's reads that say their failure in a message. The message goes after a while; a Retry stays where the missing thing would be until the
// read works, busy while it is out, with the keyboard kept on it when it fails again.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { OverlayHost } from '../../overlay/OverlayHost';
import { overlay } from '../../overlay/overlayService';
import { contextItemsFor } from '../../registries/context';
import { StudioProvider } from '../../studio/StudioProvider';
import type { NarrationApi } from '../../types';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { TooltipProvider } from '../primitives/Tooltip';
import type { Notify } from '../primitives/Toast';
import { ProductionPage } from './ProductionPage';

afterEach(() => {
  cleanup();
  act(() => overlay.getSnapshot().toasts.forEach((toast) => overlay.dismissToast(toast.id)));
});

/** One read of the host that a test answers by hand once it is held. */
function heldRead<K extends 'pickupsList' | 'chapterTrackMapList' | 'chapterTrackLinks' | 'creditsTemplates'>(method: K) {
  const answer = createMockApi()[method] as () => Promise<unknown>;
  let held = false;
  const out: { resolve: () => void; reject: () => void }[] = [];
  const read = vi.fn(() =>
    held
      ? new Promise((resolve, reject) => out.push({ resolve: () => resolve(answer()), reject: () => reject(new Error('the file is locked')) }))
      : Promise.reject(new Error('the file is locked')),
  );
  return {
    overrides: { [method]: read } as unknown as Partial<NarrationApi>,
    read,
    hold: () => (held = true),
    settle: (how: 'resolve' | 'reject') => act(async () => out.splice(0).forEach((call) => call[how]())),
  };
}

// As the app's own: a message on the overlay, by its topic.
const notify: Notify = (text, tone, action, _progress, _key, topic) => void overlay.toast(text, { tone, action, topic });

async function page(overrides: Partial<NarrationApi>) {
  const api = createMockApi(overrides);
  const data = await api.bootstrap();
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <StudioProvider>
          <TooltipProvider>
            <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
              <main tabIndex={-1}>
                <ProductionPage
                  data={data}
                  go={vi.fn()}
                  notify={notify}
                  goToScript={vi.fn()}
                  goToBooth={vi.fn()}
                  refreshBootstrap={async () => {}}
                  dawConnectGraceMs={0}
                />
              </main>
            </ChapterTrackStateProvider>
          </TooltipProvider>
        </StudioProvider>
        <OverlayHost />
      </ApiProvider>
    </MemoryRouter>,
  );
  await screen.findByRole('table', { name: 'Chapter pipeline' });
}

const messages = () =>
  overlay
    .getSnapshot()
    .toasts.filter((toast) => toast.tone === 'error')
    .map((toast) => toast.text);

const openCredits = async () => {
  const row = await screen.findByRole('row', { name: /Opening credits/ });
  act(() =>
    contextItemsFor(row)
      ?.find((item) => item.key === 'credits')
      ?.onSelect(),
  );
  await screen.findByRole('dialog', { name: 'Opening credits' });
};

const card = (title: string) => within(screen.getByRole('region', { name: title }));

const READS = [
  { what: 'the pickups', method: 'pickupsList', retry: () => card('Next up').findByRole('button', { name: 'Read the pickups again' }) },
  {
    what: 'the track links',
    method: 'chapterTrackMapList',
    retry: () => card('Chapter pipeline').findByRole('button', { name: 'Read the chapters’ track links again' }),
  },
  {
    what: "the links' detail alone",
    method: 'chapterTrackLinks',
    retry: () => card('Chapter pipeline').findByRole('button', { name: 'Read the chapters’ track links again' }),
  },
  {
    what: 'the credits',
    method: 'creditsTemplates',
    open: openCredits,
    retry: async () => within(await screen.findByRole('dialog', { name: 'Opening credits' })).findByRole('button', { name: 'Retry' }),
  },
] as const;

describe.each(READS)('$what that cannot be read', ({ method, retry, ...rest }) => {
  it('are said, and the Retry on the page outlasts the message, keeps the keyboard on a second failure and goes when they are read', async () => {
    const host = heldRead(method);
    await page(host.overrides);
    await waitFor(() => expect(messages()).toEqual([expect.stringContaining('the file is locked')]));
    // The message has left by itself.
    act(() => overlay.getSnapshot().toasts.forEach((toast) => overlay.dismissToast(toast.id)));
    if ('open' in rest) await rest.open();
    const button = await retry();

    host.hold();
    const before = host.read.mock.calls.length;
    button.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    // A second press joins the read that is out.
    await userEvent.keyboard('{Enter}');
    expect(host.read.mock.calls.length).toBe(before + 1);
    await host.settle('reject');
    await waitFor(() => expect(button.getAttribute('aria-busy')).not.toBe('true'));
    expect(document.activeElement).toBe(button);
    expect(messages()).toEqual([expect.stringContaining('the file is locked')]);

    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    await host.settle('resolve');
    await waitFor(() => expect(button.isConnected).toBe(false));
    // What was said is no longer so, and the keyboard is still on the page.
    expect(messages()).toEqual([]);
    expect(document.activeElement).not.toBe(document.body);
  });
});

it('the credits panel shows the credits in place of its Retry once they are read', async () => {
  const host = heldRead('creditsTemplates');
  await page(host.overrides);
  await openCredits();
  const dialog = within(screen.getByRole('dialog', { name: 'Opening credits' }));
  expect(await dialog.findByText('The credits could not be read.')).toBeTruthy();
  host.hold();
  await userEvent.click(dialog.getByRole('button', { name: 'Retry' }));
  await host.settle('resolve');
  expect(await dialog.findByRole('link', { name: 'Open in Script' })).toBeTruthy();
});
