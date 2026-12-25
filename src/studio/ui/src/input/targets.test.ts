// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  isGuardedTarget,
  closableLayerOpen,
  questionLayerOpen,
  keyContextOf,
  keyLayerOpen,
  modalLayerOpen,
  openModalLayer,
  takesTypedText,
  watchKeyContext,
} from './targets';

function el(html: string): Element {
  const div = document.createElement('div');
  div.innerHTML = html;
  return div.firstElementChild!;
}

describe('isGuardedTarget', () => {
  it('is false for null or a non-Element target', () => {
    expect(isGuardedTarget(null)).toBe(false);
  });

  it('is true for an element that scrolls its own content and keeps the keys for it (a toast text that overflows)', () => {
    expect(isGuardedTarget(el('<div data-owns-keys tabindex="0">long text</div>'))).toBe(true);
  });

  it('is false for plain text-flow elements', () => {
    expect(isGuardedTarget(el('<div></div>'))).toBe(false);
    expect(isGuardedTarget(document.body)).toBe(false);
  });

  it('is true for a field', () => {
    expect(isGuardedTarget(el('<input />'))).toBe(true);
    expect(isGuardedTarget(el('<textarea></textarea>'))).toBe(true);
    expect(isGuardedTarget(el('<select></select>'))).toBe(true);
    expect(isGuardedTarget(el('<div contenteditable="true"></div>'))).toBe(true);
    expect(isGuardedTarget(el('<div contenteditable="false"></div>'))).toBe(false);
  });

  it('is true for an element Space activates', () => {
    expect(isGuardedTarget(el('<button></button>'))).toBe(true);
    expect(isGuardedTarget(el('<a href="#"></a>'))).toBe(true);
    expect(isGuardedTarget(el('<summary></summary>'))).toBe(true);
    expect(isGuardedTarget(el('<div role="button"></div>'))).toBe(true);
    expect(isGuardedTarget(el('<div role="checkbox"></div>'))).toBe(true);
    expect(isGuardedTarget(el('<div role="switch"></div>'))).toBe(true);
  });

  it('is true for a KEY_WIDGET_ROLES role', () => {
    expect(isGuardedTarget(el('<div role="tab"></div>'))).toBe(true);
    expect(isGuardedTarget(el('<div role="slider"></div>'))).toBe(true);
  });

  it("is false for a read-only textbox (the Editing script): it owns no text, so its keys are the page's", () => {
    expect(isGuardedTarget(el('<div role="textbox" aria-readonly="true" tabindex="0"></div>'))).toBe(false);
    expect(isGuardedTarget(el('<div role="textbox" aria-readonly="true"><span>word</span></div>').firstElementChild)).toBe(false);
  });

  it('is true for a textbox that can be typed in', () => {
    expect(isGuardedTarget(el('<div role="textbox" tabindex="0"></div>'))).toBe(true);
    expect(isGuardedTarget(el('<div role="textbox" aria-readonly="false"></div>'))).toBe(true);
  });

  it('is false for an unrelated role', () => {
    expect(isGuardedTarget(el('<div role="note"></div>'))).toBe(false);
  });

  it('reaches up through a nested target (closest), not just the exact element', () => {
    const wrapper = el('<button><span>label</span></button>');
    expect(isGuardedTarget(wrapper.firstElementChild)).toBe(true);
  });
});

describe('takesTypedText', () => {
  it('is true for a text input, a textarea and editable content', () => {
    expect(takesTypedText(el('<input type="text">'))).toBe(true);
    expect(takesTypedText(el('<input>'))).toBe(true);
    expect(takesTypedText(el('<input type="search">'))).toBe(true);
    expect(takesTypedText(el('<textarea></textarea>'))).toBe(true);
    expect(takesTypedText(el('<div contenteditable="true"><span>x</span></div>').firstElementChild)).toBe(true);
  });

  it('is false for a select, a slider, a checkbox, a button and a non-editable target', () => {
    for (const html of ['<select></select>', '<input type="range">', '<input type="checkbox">', '<button></button>', '<div role="menuitem"></div>'])
      expect(takesTypedText(el(html))).toBe(false);
    expect(takesTypedText(null)).toBe(false);
  });
});

describe('closableLayerOpen and modalLayerOpen', () => {
  const mount = (html: string) => {
    const root = document.createElement('div');
    root.innerHTML = html;
    return root;
  };

  it('a menu or a popover popup is soft, an alert dialog or a plain dialog is modal', () => {
    expect(closableLayerOpen(mount('<div role="menu"></div>'))).toBe(true);
    expect(closableLayerOpen(mount('<div role="dialog" data-popover-popup></div>'))).toBe(true);
    expect(modalLayerOpen(mount('<div role="dialog" data-popover-popup></div>'))).toBe(false);
    expect(modalLayerOpen(mount('<div role="alertdialog"></div>'))).toBe(true);
    expect(modalLayerOpen(mount('<div role="dialog"></div>'))).toBe(true);
    expect(closableLayerOpen(mount('<div role="dialog"></div>'))).toBe(false);
  });

  it('the topmost modal layer is the last dialog or alert dialog on screen; a closing, hidden or popover one is skipped', () => {
    const two = mount('<div role="dialog" id="under"></div><div role="alertdialog" id="over"></div>');
    expect(openModalLayer(two)?.id).toBe('over');
    const closing = mount('<div role="dialog" id="under"></div><div role="dialog" id="over" data-ending-style></div>');
    expect(openModalLayer(closing)?.id).toBe('under');
    const popover = mount('<div role="dialog" id="under"></div><div role="dialog" id="over" data-popover-popup></div>');
    expect(openModalLayer(popover)?.id).toBe('under');
    expect(openModalLayer(mount('<div role="menu"></div>'))).toBeNull();
    // Each of the three hidden states `GONE` names: Base UI sets aria-hidden on the parent of a nested dialog.
    for (const wrap of ['<div hidden>', '<div inert>', '<div aria-hidden="true">'])
      expect(openModalLayer(mount(`${wrap}<div role="dialog"></div></div>`))).toBeNull();
    expect(openModalLayer(mount('<div role="dialog" id="under"></div><div aria-hidden="true"><div role="dialog" id="over"></div></div>'))?.id).toBe('under');
  });

  it('a hidden, inert or aria-hidden popup is not open', () => {
    for (const wrap of ['<div hidden>', '<div inert>', '<div aria-hidden="true">'])
      expect(closableLayerOpen(mount(`${wrap}<div role="menu"></div></div>`))).toBe(false);
  });
});

// #3906, #3931: a Base UI popup stays in the page, marked `data-ending-style`, until a frame after Escape. The key that closed it still belongs to it; a key
// pressed after it began closing belongs to the page, though focus is still on a control inside the popup.
describe('the context a keydown begins in', () => {
  const press = (target: Element): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { code: 'Numpad1', bubbles: true });
    target.dispatchEvent(event);
    return event;
  };

  it('is a layer for a key pressed while a popup is open, though the key closes it', () => {
    watchKeyContext();
    document.body.innerHTML = '<div role="dialog" data-popover-popup=""><span role="radio" id="pick" tabindex="0"></span></div>';
    const pick = document.getElementById('pick')!;
    const popup = pick.parentElement!;
    // Whatever the key's own handlers do, here closing the popup, comes after the note.
    document.addEventListener('keydown', () => popup.setAttribute('data-ending-style', ''), { once: true });
    expect(keyContextOf(press(pick))).toEqual({ layerOpen: true, targetClosing: false });
  });

  it('is no layer, and a target inside the popup is no owner of the key, once the popup has begun closing', () => {
    watchKeyContext();
    document.body.innerHTML = '<div role="dialog" data-popover-popup="" data-ending-style=""><span role="radio" id="pick" tabindex="0"></span></div>';
    expect(keyContextOf(press(document.getElementById('pick')!))).toEqual({ layerOpen: false, targetClosing: true });
  });
});

describe('the live checks and a popup that is closing', () => {
  it('count it as gone, as the key context does, so the pedal and the router agree (#3976)', () => {
    document.body.innerHTML = '<div role="dialog" data-popover-popup="" data-ending-style=""></div><div role="alertdialog" data-ending-style=""></div>';
    expect(keyLayerOpen()).toBe(false);
    expect(closableLayerOpen()).toBe(false);
    expect(modalLayerOpen()).toBe(false);
  });

  it('count it while it is open', () => {
    document.body.innerHTML = '<div role="dialog" data-popover-popup=""></div><div role="alertdialog"></div>';
    expect(keyLayerOpen()).toBe(true);
    expect(closableLayerOpen()).toBe(true);
    expect(modalLayerOpen()).toBe(true);
  });
});

describe('closableLayerOpen', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each([
    ['a menu', '<div role="menu"></div>'],
    ['a popover popup', '<div role="dialog" data-popover-popup=""></div>'],
    ['the slide-over (the engine panel)', '<div role="dialog" data-slide-over=""></div>'],
    ['the shortcut sheet (information)', '<div role="dialog" data-take-key="close"></div>'],
    ['the running take\'s "Stop recording?" (closed as a Keep recording, then the take stops)', '<div role="alertdialog" data-take-key="act"></div>'],
  ])('is true for %s that is open', (_name, html) => {
    document.body.innerHTML = html;
    expect(closableLayerOpen()).toBe(true);
  });

  it.each([
    ['a menu that is closing', '<div role="menu" data-ending-style=""></div>'],
    ['a slide-over that is closing', '<div role="dialog" data-slide-over="" data-ending-style=""></div>'],
    ['a menu that is hidden', '<div role="menu" hidden></div>'],
    ['a question', '<div role="alertdialog"></div>'],
    ['nothing', ''],
  ])('is false for %s', (_name, html) => {
    document.body.innerHTML = html;
    expect(closableLayerOpen()).toBe(false);
  });
});

describe('questionLayerOpen', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each([
    ['an alert dialog', '<div role="alertdialog"></div>'],
    ['a dialog that is neither a popover nor the slide-over', '<div role="dialog"></div>'],
    ['a dialog opened from over the slide-over', '<div role="dialog" data-slide-over=""></div><div role="dialog"></div>'],
  ])('is true for %s', (_name, html) => {
    document.body.innerHTML = html;
    expect(questionLayerOpen()).toBe(true);
  });

  it.each([
    ['the shortcut sheet (information: a take key closes it)', '<div role="dialog" data-take-key="close"></div>'],
    ['the running take\'s "Stop recording?" (a take key answers it)', '<div role="alertdialog" data-take-key="act"></div>'],
  ])('is false for %s', (_name, html) => {
    document.body.innerHTML = html;
    expect(questionLayerOpen()).toBe(false);
  });

  it('a question opened over the shortcut sheet is still a question', () => {
    document.body.innerHTML = '<div role="dialog" data-take-key="close"></div><div role="alertdialog"></div>';
    expect(questionLayerOpen()).toBe(true);
  });

  it.each([
    ['a popover popup', '<div role="dialog" data-popover-popup=""></div>'],
    ['the slide-over alone', '<div role="dialog" data-slide-over=""></div>'],
    ['a menu', '<div role="menu"></div>'],
    ['a question that is closing', '<div role="alertdialog" data-ending-style=""></div>'],
    ['a question that is hidden', '<div role="alertdialog" aria-hidden="true"></div>'],
  ])('is false for %s', (_name, html) => {
    document.body.innerHTML = html;
    expect(questionLayerOpen()).toBe(false);
  });
});

describe('keyLayerOpen: each kind of popup, however it is marked (#4191)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each(['role="dialog"', 'role="alertdialog"', 'role="menu"', 'role="listbox"', 'data-popover-popup=""', 'role="group" data-popover-popup=""'])(
    'finds %s, nested in the page',
    (attributes) => {
      document.body.innerHTML = `<main><p><span ${attributes}></span></p></main>`;
      expect(keyLayerOpen()).toBe(true);
    },
  );

  it('does not count an element with another role', () => {
    document.body.innerHTML = '<div role="button"></div><div role="tooltip"></div><div role="textbox"></div>';
    expect(keyLayerOpen()).toBe(false);
  });

  it('searches the given root only', () => {
    document.body.innerHTML = '<div role="dialog"></div><section></section>';
    expect(keyLayerOpen(document.querySelector('section')!)).toBe(false);
  });
});
