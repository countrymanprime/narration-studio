// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useRequestOut } from './useRequestOut';

afterEach(cleanup);

// #4522, #4972: a request still out is known to a component drawn after the one that sent it has gone.
describe('useRequestOut', () => {
  const mount = (host: object) => renderHook(() => useRequestOut(host));

  it('holds a key across the component that sent it going away, until the request ends', async () => {
    const host = {};
    const first = mount(host);
    let answer: () => void = () => {};
    let sent: Promise<void> = Promise.resolve();
    act(() => void (sent = first.result.current.during('delete:a', () => new Promise<void>((resolve) => (answer = resolve)))));
    first.unmount();
    const second = mount(host);
    expect(second.result.current.isOut('delete:a')).toBe(true);
    expect(second.result.current.isOut('delete:b')).toBe(false);
    await act(async () => {
      answer();
      await sent;
    });
    expect(second.result.current.isOut('delete:a')).toBe(false);
  });

  it('lets the key go when the request fails, and keeps one host’s keys from another’s', async () => {
    const one = mount({});
    const other = mount({});
    let fail: () => void = () => {};
    let sent: Promise<unknown> = Promise.resolve();
    act(
      () => void (sent = one.result.current.during('clear', () => new Promise((_, reject) => (fail = () => reject(new Error('no'))))).catch(() => undefined)),
    );
    expect(one.result.current.isOut('clear')).toBe(true);
    expect(other.result.current.isOut('clear')).toBe(false);
    await act(async () => {
      fail();
      await sent;
    });
    expect(one.result.current.isOut('clear')).toBe(false);
  });
});
