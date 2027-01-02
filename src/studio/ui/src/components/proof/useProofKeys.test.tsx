// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render as renderBare } from '@testing-library/react';
import { CommandRouter, CommandScope } from '../../input/router';
import { defaultKeymap, type Keymap } from '../../input/keymap';
import { press, useProofKeys } from './useProofKeys';
import { pressAgeMs } from '../primitives/echoGuard';
import type { ReactElement, ReactNode } from 'react';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';

// The hook reads the narrator's keys for the jump menu's rows.
const render = (ui: ReactElement, options?: { container?: HTMLElement }) =>
  renderBare(ui, { ...options, wrapper: ({ children }: { children: ReactNode }) => <ApiProvider api={createMockApi()}>{children}</ApiProvider> });
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

// #4108: Space on an off Hear it answers with its reason, which is the button's own to say, so the key presses it.
describe('press', () => {
  const inspector = (attrs: string) => {
    document.body.innerHTML = `<aside aria-label="Note"><button aria-label="Hear it, 3 s either side" ${attrs}></button></aside>`;
    const clicked = vi.fn();
    document.querySelector('button')!.addEventListener('click', clicked);
    press('Hear it');
    return clicked;
  };

  it('presses a control that is off with a reason, and never a disabled one', () => {
    expect(inspector('aria-disabled="true"')).toHaveBeenCalledTimes(1);
    expect(inspector('disabled')).not.toHaveBeenCalled();
  });

  // A busy page handles the key late: the click made for it must not pass for a press made now (#5188).
  it('gives the button the age of the key that pressed it', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    let age = -1;
    document.body.innerHTML = '<aside aria-label="Note"><button>Defer</button></aside>';
    document.querySelector('button')!.addEventListener('click', () => (age = pressAgeMs()));
    const key = new KeyboardEvent('keydown', { code: 'KeyD' });
    Object.defineProperty(key, 'timeStamp', { value: performance.now() });
    vi.advanceTimersByTime(1500);
    window.dispatchEvent(key);
    press('Defer');
    expect(age).toBe(1500);
    vi.useRealTimers();
  });
});

describe('Escape and a layer (#4023)', () => {
  const toAllChapters = vi.fn();
  function Keys() {
    useProofKeys({ order: [], selectedId: null, select: () => {}, step: () => {}, allChapters: false, toAllChapters });
    return null;
  }
  const escapeWith = (layer: string) => {
    toAllChapters.mockClear();
    cleanup();
    document.body.innerHTML = layer;
    render(
      <CommandRouter>
        <CommandScope kind="page">
          <Keys />
        </CommandScope>
      </CommandRouter>,
      { container: document.body.appendChild(document.createElement('div')) },
    );
    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
    return toAllChapters.mock.calls.length;
  };

  it('leaves an open menu its Escape, and takes it while the menu is only closing', () => {
    expect(escapeWith('<div role="menu"></div>')).toBe(0);
    expect(escapeWith('<div role="menu" data-ending-style=""></div>')).toBe(1);
  });
});

describe('Escape from a field (#4023)', () => {
  const toAllChapters = vi.fn();
  function Keys() {
    useProofKeys({ order: [], selectedId: null, select: () => {}, step: () => {}, allChapters: false, toAllChapters });
    return null;
  }
  const press = (code: string, keymap?: Keymap) => {
    toAllChapters.mockClear();
    cleanup();
    const view = render(
      <CommandRouter {...(keymap ? { keymap } : {})}>
        <CommandScope kind="page">
          <Keys />
        </CommandScope>
        <textarea />
      </CommandRouter>,
    );
    fireEvent.keyDown(view.container.querySelector('textarea')!, { key: code, code });
    return toAllChapters.mock.calls.length;
  };

  it('leaves from a text box on Escape, but never on a letter the command is rebound to', () => {
    expect(press('Escape')).toBe(1);
    const rebound: Keymap = { ...defaultKeymap(), 'proof.escape': [{ source: 'keyboard', code: 'KeyQ', modifiers: [] }] };
    expect(press('KeyQ', rebound)).toBe(0);
  });
});
