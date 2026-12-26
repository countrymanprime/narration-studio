// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { askFocus, focusHoldingKeys } from './focusIsLost';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('a stand-in that holds the page’s keys (#4513)', () => {
  const mount = () => {
    document.body.innerHTML = '<button>a</button><button>b</button>';
    return [...document.querySelectorAll('button')];
  };

  it('holds them until focus leaves it for another control', () => {
    const [a, b] = mount();
    focusHoldingKeys(a);
    expect(a!.hasAttribute('data-owns-keys')).toBe(true);
    b!.focus();
    expect(a!.hasAttribute('data-owns-keys')).toBe(false);
  });

  it('keeps them through a window switch, which blurs the control and leaves it the active one', () => {
    const [a] = mount();
    focusHoldingKeys(a);
    a!.dispatchEvent(new FocusEvent('blur'));
    expect(a!.hasAttribute('data-owns-keys')).toBe(true);
  });
});

describe('a focus asked for now and given later (#4685)', () => {
  afterEach(() => vi.useRealTimers());

  const mount = () => {
    document.body.innerHTML =
      '<button id="asker">asker</button><button id="other">other</button><input id="target" /><div role="menu"><button id="item">item</button></div>';
    const at = (id: string) => document.getElementById(id) as HTMLElement;
    at('asker').focus();
    return { at, target: () => document.getElementById('target') };
  };
  const press = (on: Element | Document, key: string, init: KeyboardEventInit = {}) =>
    on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));

  it.each([
    ['where it was asked', 'asker'],
    ['nothing', undefined],
    ['a closing menu', 'item'],
  ])('is given with the focus on %s', (_name, id) => {
    const { at, target } = mount();
    const ask = askFocus();
    if (id) at(id).focus();
    else at('asker').blur();
    expect(ask.give(target)).toBe(at('target'));
    expect(document.activeElement).toBe(at('target'));
    ask.cancel();
  });

  it('is not given where the focus is somewhere else, unless the caller knows that place', () => {
    const { at, target } = mount();
    const ask = askFocus();
    at('other').focus();
    expect(ask.give(target)).toBeNull();
    expect(ask.give(target, { also: (now) => now === at('other') })).toBe(at('target'));
    ask.cancel();
  });

  it.each([
    ['a pointer press', (on: HTMLElement) => on.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))],
    ['a key on something', (on: HTMLElement) => press(on, 'Tab')],
  ])('%s ends the wait, even with the focus back where it was asked', (_name, act) => {
    const { at, target } = mount();
    const onMovedOn = vi.fn();
    const ask = askFocus({ onMovedOn });
    act(at('asker'));
    expect(ask.give(target)).toBeNull();
    expect(onMovedOn).toHaveBeenCalledTimes(1);
  });

  it('a held key’s repeats, a lone modifier and an echo do not end it', () => {
    const { at, target } = mount();
    const ask = askFocus({ echo: (event) => event instanceof KeyboardEvent && event.key === 'Escape' });
    press(at('asker'), 'Enter', { repeat: true });
    press(at('asker'), 'Shift');
    press(at('asker'), 'Control');
    press(at('asker'), 'Escape');
    expect(ask.give(target)).toBe(at('target'));
    ask.cancel();
  });

  it('a key with the focus nowhere keeps the wait, unless it takes the focus somewhere', () => {
    vi.useFakeTimers();
    const { at, target } = mount();
    at('asker').blur();
    const stays = askFocus();
    press(document, 'a');
    // Not every pending timer: the ask's own end is one of them.
    vi.advanceTimersByTime(1);
    expect(stays.give(target)).toBe(at('target'));
    stays.cancel();
    at('target').blur();
    const goes = askFocus();
    press(document, 'Tab');
    at('other').focus();
    vi.advanceTimersByTime(1);
    at('other').blur();
    expect(goes.give(target)).toBeNull();
  });

  it('where the closing menu gave it back counts, once the wait for that is over', () => {
    vi.useFakeTimers();
    const { at, target } = mount();
    const inside = document.createElement('div');
    document.body.append(inside);
    const ask = askFocus({ handBack: { ms: 50, outside: inside } });
    at('other').focus();
    vi.advanceTimersByTime(60);
    expect(ask.give(target)).toBe(at('target'));
    ask.cancel();
  });

  it('looks the target up when it is given, and leaves one that has gone', () => {
    const { at } = mount();
    const gone = at('target');
    const ask = askFocus();
    gone.remove();
    expect(ask.give(() => gone)).toBeNull();
    expect(ask.give(() => null)).toBeNull();
    ask.cancel();
  });

  it('scrolls only for a caller that asks', () => {
    const { at, target } = mount();
    const focus = vi.spyOn(at('target'), 'focus');
    const ask = askFocus();
    ask.give(target);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    at('asker').focus();
    ask.give(target, { scroll: true });
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: false });
    ask.cancel();
  });

  it.each([
    ['switched off', (element: HTMLElement) => element.setAttribute('disabled', '')],
    ['hidden', (element: HTMLElement) => element.setAttribute('hidden', '')],
  ])('gives nothing to a target that is %s', (_name, off) => {
    const { at, target } = mount();
    off(at('target'));
    const ask = askFocus();
    expect(ask.give(target)).toBeNull();
    expect(document.activeElement).toBe(at('asker'));
    ask.cancel();
  });

  it('a popover opened since the ask is moved on, even by a key from nowhere; a closing one is not', () => {
    const { at, target } = mount();
    at('asker').blur();
    const ask = askFocus();
    const popover = document.createElement('div');
    popover.setAttribute('data-popover-popup', '');
    popover.innerHTML = '<button>in it</button>';
    document.body.append(popover);
    popover.querySelector('button')!.focus();
    expect(ask.give(target)).toBeNull();
    popover.setAttribute('data-closed', '');
    expect(ask.give(target)).toBe(at('target'));
    ask.cancel();
  });

  it('gives back to a keyboard whose control went after a key on it, when the caller says so', () => {
    const { at, target } = mount();
    const ask = askFocus();
    press(at('asker'), 'ArrowDown');
    expect(ask.give(target, { whenLost: true })).toBeNull();
    at('asker').remove();
    expect(ask.give(target)).toBeNull();
    expect(ask.give(target, { whenLost: true })).toBe(at('target'));
    ask.cancel();
  });

  it('a wait ended by a press stays ended when the focus later falls to nothing', () => {
    const { at, target } = mount();
    const ask = askFocus();
    at('asker').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    at('asker').remove();
    expect(ask.give(target, { whenLost: true })).toBeNull();
    ask.cancel();
  });

  it('gives nothing once cancelled', () => {
    const { target } = mount();
    const ask = askFocus();
    ask.cancel();
    expect(ask.give(target)).toBeNull();
  });
});
