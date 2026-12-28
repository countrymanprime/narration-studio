// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickGivesThePageTheKeyboard, useGiveBackUnclickedPress } from './useGiveBackUnclickedPress';

// A press dragged off a control: the keyboard goes back to where it was before the press (#4867, #4891).
describe('useGiveBackUnclickedPress', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML =
      '<input id="field" /><button id="moving">Next</button><button id="other">Other</button><a id="link" href="#x">Link</a>' +
      '<div id="tab" role="tab" tabindex="0">Tab</div><div id="slider" role="slider" tabindex="0">Window</div><button id="held" data-acts-on-press>Scroll</button>' +
      '<button id="menu">Menu</button><button id="pick" role="combobox">Pick</button><p id="words" tabindex="0">words</p>';
    renderHook(() => useGiveBackUnclickedPress());
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const at = (id: string) => document.getElementById(id)!;
  const pointer = (type: string, target: EventTarget, button = 0) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, button }));
  /** A press as the browser makes it: the control takes the keyboard at the press, and clicks only when let go over it. */
  const press = (id: string, { click = false, end = 'pointerup', button = 0 } = {}) => {
    pointer('pointerdown', at(id), button);
    at(id).focus();
    pointer(end, document.body, button);
    if (click) at(id).click();
    vi.runAllTimers();
  };

  it.each(['pointerup', 'pointercancel'])('gives the keyboard back after a press ended by %s with no click', (end) => {
    at('field').focus();
    press('moving', { end });
    expect(document.activeElement).toBe(at('field'));
  });

  it('leaves the control with nothing to give back to', () => {
    press('moving');
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps the control that was clicked', () => {
    at('field').focus();
    press('moving', { click: true });
    expect(document.activeElement).toBe(at('moving'));
  });

  it('keeps the keyboard where the press itself took it elsewhere', () => {
    at('field').focus();
    pointer('pointerdown', at('moving'));
    at('other').focus();
    pointer('pointerup', document.body);
    vi.runAllTimers();
    expect(document.activeElement).toBe(at('other'));
  });

  it.each(['link', 'tab'])('gives the keyboard back from a %s too', (id) => {
    at('field').focus();
    press(id);
    expect(document.activeElement).toBe(at('field'));
  });

  it.each([
    ['a slider', 'slider', 0],
    ['a button that acts while held', 'held', 0],
    ["a drop-down's trigger", 'pick', 0],
    ['what is not a control', 'words', 0],
    ['another mouse button', 'moving', 2],
  ])('does nothing for %s', (_case, id, button) => {
    at('field').focus();
    press(id, { button });
    expect(document.activeElement).toBe(at(id));
  });

  /** A press on the menu button that opens its menu, dragged off: the menu has the keyboard until it closes. */
  const pressMenu = () => {
    document.body.insertAdjacentHTML('beforeend', '<div role="menu"><div id="row" role="menuitem" tabindex="-1">Row</div></div>');
    at('field').focus();
    pointer('pointerdown', at('menu'));
    at('menu').setAttribute('aria-expanded', 'true');
    at('row').focus();
    pointer('pointerup', document.body);
  };
  const closeMenu = () => {
    at('menu').setAttribute('aria-expanded', 'false');
    at('menu').focus();
    document.querySelector('[role="menu"]')!.remove();
  };

  it('leaves the keyboard in a menu still open after letting go', () => {
    pressMenu();
    const row = at('row');
    vi.advanceTimersByTime(5000);
    expect(document.activeElement).toBe(row);
  });

  it('gives the keyboard back once a menu the release closed again is gone, with nothing chosen', () => {
    pressMenu();
    vi.advanceTimersByTime(100);
    closeMenu();
    vi.runAllTimers();
    expect(document.activeElement).toBe(at('field'));
  });

  it('counts a release that picks a row of the menu as having done something', () => {
    pressMenu();
    at('row').click();
    closeMenu();
    vi.runAllTimers();
    expect(document.activeElement).toBe(at('menu'));
  });

  it('gives up waiting on a menu at the next press', () => {
    pressMenu();
    pointer('pointerdown', at('words'));
    closeMenu();
    vi.runAllTimers();
    expect(document.activeElement).toBe(at('menu'));
  });

  it('moves nothing once the narrator has pressed a key', () => {
    at('field').focus();
    pointer('pointerdown', at('moving'));
    at('moving').focus();
    at('moving').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    pointer('pointerup', document.body);
    vi.runAllTimers();
    expect(document.activeElement).toBe(at('moving'));
  });

  it('gives the page the keyboard where what had it is gone', () => {
    at('field').focus();
    pointer('pointerdown', at('moving'));
    at('moving').focus();
    at('field').remove();
    pointer('pointerup', document.body);
    vi.runAllTimers();
    expect(document.activeElement).toBe(document.body);
  });

  it.each([
    ['for its box', '<label for="box" id="words-of">Words</label><input type="checkbox" id="box" />'],
    ['around its radio', '<label id="words-of"><input type="radio" />Words</label>'],
    ['around a switch', '<label id="words-of"><span role="switch" tabindex="0"></span>Words</label>'],
  ])('gives the keyboard back after a press on a label %s', (_case, html) => {
    document.body.insertAdjacentHTML('beforeend', `<div id="holder" tabindex="-1">${html}</div>`);
    at('field').focus();
    pointer('pointerdown', at('words-of'));
    // The browser takes the keyboard to what holds the label.
    at('holder').focus();
    pointer('pointerup', document.body);
    vi.runAllTimers();
    expect(document.activeElement).toBe(at('field'));
  });

  it('leaves the keyboard with the page after a label press that began with nothing focused', () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="holder" tabindex="-1"><label id="words-of"><input type="checkbox" />Words</label></div>');
    pointer('pointerdown', at('words-of'));
    at('holder').focus();
    pointer('pointerup', document.body);
    vi.runAllTimers();
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves a label that is a field’s caption alone', () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="holder" tabindex="-1"><label for="field" id="words-of">Name</label></div>');
    at('other').focus();
    pointer('pointerdown', at('words-of'));
    at('holder').focus();
    pointer('pointerup', document.body);
    vi.runAllTimers();
    expect(document.activeElement).toBe(at('holder'));
  });

  it('keeps a button that had the keyboard before the press', () => {
    at('moving').focus();
    press('moving');
    expect(document.activeElement).toBe(at('moving'));
  });

  it('counts a click that is stopped before it reaches the button', () => {
    const stop = (event: Event) => event.stopPropagation();
    document.addEventListener('click', stop, true);
    at('field').focus();
    press('moving', { click: true });
    document.removeEventListener('click', stop, true);
    expect(document.activeElement).toBe(at('moving'));
  });

  it('ignores a press on nothing that is an element', () => {
    expect(() => pointer('pointerdown', document)).not.toThrow();
  });

  it('stops listening once the page is gone', () => {
    cleanup();
    at('field').focus();
    press('moving');
    expect(document.activeElement).toBe(at('moving'));
  });
});

// Where Space plays (Editing and Proof), a click on one of the page's buttons gives the keyboard back too (#4932).
describe('useGiveBackUnclickedPress, after a click where Space plays', () => {
  const path = window.location.pathname;
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/editing');
    document.body.innerHTML =
      '<button id="rail">Rail</button><main><input id="field" /><div id="script" tabindex="0">Script</div><button id="tool">Zoom</button><button id="other">Other</button>' +
      '<button id="opens" aria-haspopup="menu">Menu</button><button id="drawer-toggle" data-keeps-after-click>Drawer</button><button id="arrow" data-acts-on-press>Scroll</button>' +
      '<div role="dialog"><button id="inside">OK</button></div><button data-chapter-picker id="picker">Chapter</button></main>' +
      '<div data-chapter-list><div role="menuitemradio" tabindex="-1" id="chapter">Two</div></div>';
    renderHook(() => useGiveBackUnclickedPress());
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    document.body.innerHTML = '';
    window.history.replaceState(null, '', path);
  });

  const at = (id: string) => document.getElementById(id)!;
  const press = (id: string, { click = true } = {}) => {
    at(id).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    at(id).focus();
    document.body.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    if (click) at(id).click();
    vi.runAllTimers();
  };
  const noDialog = () => document.querySelector('[role="dialog"]')!.remove();

  /** A tap as the browser makes it: the finger is lifted first, and the button takes the keyboard with the click that follows. */
  const tap = (id: string) => {
    at(id).dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true, button: 0 }), { pointerType: 'touch' }));
    document.body.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    vi.advanceTimersByTime(3);
    at(id).focus();
    at(id).click();
    vi.advanceTimersByTime(50);
  };

  it('gives it back after a tap, and after the next and the next', () => {
    noDialog();
    at('script').focus();
    for (const id of ['tool', 'other', 'tool', 'arrow']) {
      tap(id);
      expect(document.activeElement).toBe(at('script'));
    }
  });

  it('leaves the page the keyboard after a button that removes its row, not the box it was in', () => {
    noDialog();
    at('tool').setAttribute('data-row-remove', 'true');
    at('field').focus();
    press('tool');
    expect(document.activeElement).toBe(document.body);
  });

  it('lets Tab go on from the clicked button', () => {
    noDialog();
    press('tool');
    expect(document.activeElement).toBe(document.body);
    at('tool').dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Tab' }));
    expect(document.activeElement).toBe(at('tool'));
  });

  it('keeps the keyboard with the page when the box it went back to goes away', () => {
    noDialog();
    at('field').focus();
    press('tool');
    at('field').remove();
    at('script').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(clickGivesThePageTheKeyboard()).toBe(true);
  });

  it('gives it back when the button went with what it did', () => {
    noDialog();
    at('script').focus();
    at('tool').addEventListener('click', () => at('tool').remove());
    press('tool');
    expect(document.activeElement).toBe(at('script'));
  });

  it.each(['field', 'script'])('goes back to the %s it was in', (id) => {
    noDialog();
    at(id).focus();
    press('tool');
    expect(document.activeElement).toBe(at(id));
  });

  it.each([
    ['nothing', undefined],
    ['another button', 'other'],
    ['the button itself', 'tool'],
  ])('goes to the page where it was on %s', (_case, from) => {
    noDialog();
    if (from) at(from).focus();
    press('tool');
    expect(document.activeElement).toBe(document.body);
  });

  it('takes it from a held arrow at the release, clicked or not', () => {
    noDialog();
    press('arrow', { click: false });
    expect(document.activeElement).toBe(document.body);
  });

  it.each(['opens', 'drawer-toggle', 'rail'])('leaves it on %s', (id) => {
    noDialog();
    press(id);
    expect(document.activeElement).toBe(at(id));
  });

  it('leaves it on a button while a dialog is open', () => {
    press('tool');
    expect(document.activeElement).toBe(at('tool'));
    press('inside');
    expect(document.activeElement).toBe(at('inside'));
  });

  it('takes it from the chapter list’s button once a chapter is picked with the mouse', () => {
    at('chapter').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    vi.advanceTimersByTime(60);
    at('picker').focus();
    vi.runAllTimers();
    expect(document.activeElement).toBe(document.body);
  });

  it('says so only until the keyboard goes elsewhere, a key or another press', () => {
    noDialog();
    press('tool');
    expect(clickGivesThePageTheKeyboard()).toBe(true);
    at('other').focus();
    expect(clickGivesThePageTheKeyboard()).toBe(false);
    press('tool');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(clickGivesThePageTheKeyboard()).toBe(false);
    press('opens');
    expect(clickGivesThePageTheKeyboard()).toBe(false);
  });

  it('leaves it on a button on a page where Space does not play', () => {
    noDialog();
    window.history.replaceState(null, '', '/booth');
    press('tool');
    expect(document.activeElement).toBe(at('tool'));
  });
});
