// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DawCapabilities } from '../../api/contracts/daw';
import { DAW_SETUPS } from '../../fixtures/daw';
import type { DawSession, DawSessionState } from '../../daw/dawSession';
import { DawSessionContext } from '../../daw/useDawSession';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import { createOverlayService } from '../../overlay/overlayService';
import { useDawAwayTracker } from './useDawAwayTracker';
import { useHoldToasts } from '../primitives/Toast';
import { noteAnswered, useDawToast } from './useDawToast';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const CONNECTING = 'Connecting to REAPER…';
const OFF = 'REAPER is not connected.';

function Probe({ off, final, hold = false }: { off: string | null; final: boolean; hold?: boolean }) {
  useHoldToasts(hold);
  useDawToast(off, final, () => undefined);
  return null;
}

function setup() {
  vi.useFakeTimers();
  const service = createOverlayService();
  const texts = () => service.getSnapshot().toasts.map((toast) => toast.text);
  const view = (props: { off: string | null; final: boolean; hold?: boolean } | null) => (
    <OverlayProvider service={service}>{props ? <Probe {...props} /> : null}</OverlayProvider>
  );
  const wait = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  return { service, texts, view, wait };
}

describe('the DAW toast (#4060)', () => {
  it('does not step "not connected" back to "Connecting…" when the grace starts again (a project switch is not a DAW event)', async () => {
    const { texts, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: CONNECTING, final: false }));
    await wait(1_200);
    expect(texts()).toEqual([CONNECTING]);
    page.rerender(view({ off: OFF, final: true }));
    await wait(1_200);
    expect(texts()).toEqual([OFF]);
    page.rerender(view({ off: CONNECTING, final: false }));
    await wait(3_000);
    expect(texts()).toEqual([OFF]);
  });

  it('says nothing once the last page that says the state is gone, even for a word that was waiting out the settle time', async () => {
    const { texts, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: OFF, final: true }));
    await wait(400);
    page.rerender(view(null));
    await wait(3_000);
    expect(texts()).toEqual([]);
  });

  it('a word held while a modal is open is dropped when the DAW answers before it closes', async () => {
    const { service, texts, view, wait } = setup();
    const page = render(view({ off: null, final: false, hold: true }));
    page.rerender(view({ off: OFF, final: true, hold: true }));
    await wait(3_000);
    expect(texts()).toEqual([OFF]);
    act(() => {
      noteAnswered(service, 'REAPER');
    });
    page.rerender(view({ off: null, final: false, hold: true }));
    await wait(3_000);
    expect(texts()).toEqual([]);
    page.rerender(view({ off: null, final: false, hold: false }));
    await wait(3_000);
    expect(texts()).toEqual([]);
  });

  it('after a held word was dropped by an answer, the next drop is said once it holds', async () => {
    const { service, texts, view, wait } = setup();
    const page = render(view({ off: null, final: false, hold: true }));
    page.rerender(view({ off: OFF, final: true, hold: true }));
    await wait(3_000);
    act(() => {
      noteAnswered(service, 'REAPER');
    });
    page.rerender(view({ off: null, final: false, hold: false }));
    await wait(100);
    page.rerender(view({ off: OFF, final: true, hold: false }));
    await wait(500);
    expect(texts()).toEqual([]);
    await wait(700);
    expect(texts()).toEqual([OFF]);
  });

  it('removes "connected" the instant the DAW drops again, and the new word still settles for a second', async () => {
    const { service, texts, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: OFF, final: true }));
    await wait(1_200);
    expect(texts()).toEqual([OFF]);
    act(() => {
      noteAnswered(service, 'REAPER');
    });
    page.rerender(view({ off: null, final: false }));
    await wait(1_200);
    expect(texts()).toEqual(['REAPER is connected.']);
    page.rerender(view({ off: OFF, final: true }));
    await wait(10);
    expect(texts()).toEqual([]);
    await wait(1_200);
    expect(texts()).toEqual([OFF]);
  });
});

describe('the app tracker (#4060)', () => {
  function Tracker() {
    useDawAwayTracker();
    return null;
  }
  const stateWith = (caps: DawCapabilities | null): DawSessionState =>
    ({ caps, capsCheckedAt: null, capsHeardAt: null, capsReadFailed: false, capsError: '', choice: undefined, offSince: null }) as unknown as DawSessionState;

  it('does not take a DAW that has not been heard from (no read yet, or the session stopped) for one that answered', async () => {
    const { service, texts, wait } = setup();
    let state = stateWith(structuredClone(DAW_SETUPS['reaper-off']));
    const listeners = new Set<() => void>();
    const session = {
      getState: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      checkConnection: async () => undefined,
      takeCapabilities: () => undefined,
    } as unknown as DawSession;
    const tree = (
      <DawSessionContext.Provider value={session}>
        <OverlayProvider service={service}>
          <Tracker />
          <Probe off={OFF} final />
        </OverlayProvider>
      </DawSessionContext.Provider>
    );
    render(tree);
    await wait(10);
    expect(texts()).toEqual([OFF]);
    state = stateWith(null);
    await act(async () => {
      for (const listener of listeners) listener();
    });
    await wait(2_000);
    expect(texts()).toEqual([OFF]);
  });
});
