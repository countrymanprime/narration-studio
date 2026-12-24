// @vitest-environment jsdom
// A list draws one DAW gate a row (Pickups' Show in DAW). Each asking and subscribing for itself made 1,700 lines ask the host 1,700 times and hand
// every answer to every line, which froze the page for minutes (#4351). However many callers there are, the client is asked and subscribed to once.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/ApiContext';
import type { DawCapabilities } from '../api/contracts/daw';
import { DAW_CHOICE_READ_MS } from '../daw/dawSession';
import { createMockApi } from '../api/mockApi';
import { DAW_SETUPS } from '../fixtures/daw';
import { createMockDawClient, type DawClient } from '../ports/daw';
import { PortOverrides, usePort } from '../ports/usePort';
import { useDawCapabilities } from './useDawCapabilities';

afterEach(cleanup);

const REAPER: DawCapabilities = DAW_SETUPS.reaper;
const ROWS = 300;

function countingDaw() {
  const listeners = new Set<(next: DawCapabilities) => void>();
  const capabilities = vi.fn(async () => structuredClone(REAPER));
  const subscribeCapabilities = vi.fn((onUpdate: (next: DawCapabilities) => void) => {
    listeners.add(onUpdate);
    return () => void listeners.delete(onUpdate);
  });
  const client: DawClient = { ...createMockDawClient(REAPER), capabilities, subscribeCapabilities };
  return { client, capabilities, subscribeCapabilities, listeners };
}

let renders = 0;
function Row() {
  renders += 1;
  const { caps } = useDawCapabilities();
  return <li>{caps ? String(caps.reachable) : 'asking'}</li>;
}

const tree = (client: DawClient, rows: number) => (
  <ApiProvider api={createMockApi()}>
    <PortOverrides clients={{ daw: client }}>
      <ul>
        {Array.from({ length: rows }, (_, i) => (
          <Row key={i} />
        ))}
      </ul>
    </PortOverrides>
  </ApiProvider>
);

const answered = (rows: number, text: string) => waitFor(() => expect(screen.queryAllByText(text)).toHaveLength(rows));

describe('useDawCapabilities over a long list', () => {
  it('asks once and subscribes once however many callers, and draws each caller a few times', async () => {
    const daw = countingDaw();
    renders = 0;
    const view = render(tree(daw.client, ROWS));
    await answered(ROWS, 'true');
    expect(daw.capabilities).toHaveBeenCalledTimes(1);
    expect(daw.subscribeCapabilities).toHaveBeenCalledTimes(1);
    expect(renders).toBeLessThanOrEqual(ROWS * 2);

    act(() => daw.listeners.forEach((listener) => listener({ ...structuredClone(REAPER), reachable: false })));
    await answered(ROWS, 'false');
    view.unmount();
    expect(daw.listeners.size).toBe(0);
  });

  it('asks again for a caller that mounts later, and afresh once every caller has left', async () => {
    const daw = countingDaw();
    const view = render(tree(daw.client, 1));
    await answered(1, 'true');
    view.rerender(tree(daw.client, 2));
    await answered(2, 'true');
    expect(daw.capabilities).toHaveBeenCalledTimes(2);
    view.rerender(tree(daw.client, 0));
    view.rerender(tree(daw.client, 1));
    await answered(1, 'true');
    expect(daw.capabilities).toHaveBeenCalledTimes(3);
    expect(daw.subscribeCapabilities).toHaveBeenCalledTimes(2);
  });

  it('keeps the report held when a later read is refused', async () => {
    const daw = countingDaw();
    const view = render(tree(daw.client, 1));
    await answered(1, 'true');
    daw.capabilities.mockRejectedValueOnce(new Error('the host did not answer'));
    await act(async () => view.rerender(tree(daw.client, 2)));
    expect(daw.capabilities).toHaveBeenCalledTimes(2);
    await answered(2, 'true');
  });

  it('says a first read failed, and Retry asks again even over a read that never answers', async () => {
    const daw = countingDaw();
    daw.capabilities.mockRejectedValueOnce(new Error('refused')).mockReturnValueOnce(new Promise<DawCapabilities>(() => {}));
    let retry = () => {};
    function Gate() {
      const state = useDawCapabilities();
      retry = state.retry;
      return <output>{state.failed ? 'failed' : state.caps ? 'heard' : 'asking'}</output>;
    }
    render(
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{ daw: daw.client }}>
          <Gate />
        </PortOverrides>
      </ApiProvider>,
    );
    await screen.findByText('failed');
    act(() => retry());
    act(() => retry());
    await screen.findByText('heard');
    expect(daw.capabilities).toHaveBeenCalledTimes(3);
  });

  it('asks again for a later caller once a read has gone unanswered for too long', async () => {
    vi.useFakeTimers();
    try {
      const daw = countingDaw();
      daw.capabilities.mockReturnValueOnce(new Promise<DawCapabilities>(() => {}));
      const view = render(tree(daw.client, 1));
      await act(async () => vi.advanceTimersByTimeAsync(DAW_CHOICE_READ_MS));
      await act(async () => view.rerender(tree(daw.client, 2)));
      expect(daw.capabilities).toHaveBeenCalledTimes(2);
      expect(screen.queryAllByText('true')).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops an answer that was asked for before every caller left', async () => {
    const daw = countingDaw();
    let late = (_caps: DawCapabilities) => {};
    daw.capabilities
      .mockReturnValueOnce(new Promise<DawCapabilities>((resolve) => (late = resolve)))
      .mockReturnValueOnce(new Promise<DawCapabilities>(() => {}));
    const view = render(tree(daw.client, 1));
    view.rerender(tree(daw.client, 0));
    view.rerender(tree(daw.client, 1));
    await act(async () => late(structuredClone(REAPER)));
    expect(screen.queryAllByText('asking')).toHaveLength(1);
  });

  it('gives every component the same host daw client, so their report is one', () => {
    const seen = new Set<DawClient>();
    function Client() {
      seen.add(usePort('daw'));
      return null;
    }
    render(
      <ApiProvider api={createMockApi()}>
        <Client />
        <Client />
      </ApiProvider>,
    );
    expect(seen.size).toBe(1);
  });
});
