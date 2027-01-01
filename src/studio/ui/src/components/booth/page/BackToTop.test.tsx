// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultKeymap } from '../../../input/keymap';
import { BackToTop } from './BackToTop';
import { BACK_TO_TOP } from '../toastSentences';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.replaceChildren();
});

const rect = (top: number, bottom: number): DOMRect => ({ top, bottom, left: 0, right: 100, x: 0, y: top, width: 100, height: bottom - top }) as DOMRect;

/** The chapter's top has left the text box; every button stands in one place, so a focused one lies on "Back to top". */
function mount(): { focusIn: (region: boolean) => void } {
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.matches('[data-paragraph]')) return rect(0, 10);
    if (this.matches('[data-booth-text]')) return rect(100, 500);
    return rect(440, 480);
  });
  const page = createRef<HTMLDivElement>();
  render(
    <div ref={page}>
      <div data-booth-text tabIndex={-1}>
        <p data-paragraph>One.</p>
      </div>
      <BackToTop page={page} keymap={defaultKeymap()} onPress={() => {}} />
    </div>,
  );
  // The page's ref is set after the button's own first look: any change of the page has it look again.
  act(() => {
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(100);
  });
  return {
    focusIn: (region) => {
      const holder = document.body.appendChild(document.createElement('div'));
      if (region) holder.dataset.toastRegion = 'true';
      const control = holder.appendChild(document.createElement('button'));
      act(() => {
        control.focus();
        vi.advanceTimersByTime(100);
      });
    },
  };
}

const hidden = () => screen.getByText(BACK_TO_TOP, { exact: false }).closest('div')!.className.includes('invisible');

describe('Back to top and the focused control', () => {
  it('gives way to a focused control that stands where it is', () => {
    const page = mount();
    expect(hidden()).toBe(false);
    page.focusIn(false);
    expect(hidden()).toBe(true);
  });

  // #5143: a toast's buttons stand at its right edge, over the button's place until the stack is placed clear of it; hidden, it was no longer kept clear of.
  it('stays for a focused control of a message, which places itself clear of it', () => {
    const page = mount();
    page.focusIn(true);
    expect(hidden()).toBe(false);
  });
});
