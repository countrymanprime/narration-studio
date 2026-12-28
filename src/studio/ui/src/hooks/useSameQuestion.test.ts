// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useSameQuestion } from './useSameQuestion';

afterEach(cleanup);

// #4913: an answer that comes after its question was left must not close the next one.
describe('useSameQuestion', () => {
  const setup = () => renderHook(({ question }: { question: unknown }) => useSameQuestion(question), { initialProps: { question: 'first' as unknown } });

  it('says yes while the question that was asked is still up', () => {
    const { result, rerender } = setup();
    const stillAsked = result.current();
    rerender({ question: 'first' });
    expect(stillAsked()).toBe(true);
  });

  it('says no once it was closed, even when the same one is asked again', () => {
    const { result, rerender } = setup();
    const stillAsked = result.current();
    rerender({ question: undefined });
    expect(stillAsked()).toBe(false);
    rerender({ question: 'first' });
    expect(stillAsked()).toBe(false);
  });

  it('says no once the component that asked is gone', () => {
    const { result, unmount } = setup();
    const stillAsked = result.current();
    unmount();
    expect(stillAsked()).toBe(false);
  });
});
