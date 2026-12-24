// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { isExemptAxeNode } from '../tests/visual/lib/validators';

// What the visual suite does not count against a page (#157): as narrow as the reason for it, so a new popup cannot hide behind it.
describe('isExemptAxeNode', () => {
  const draw = (html: string): Element => {
    const root = document.createElement('div');
    root.innerHTML = html;
    return root.firstElementChild!;
  };
  const guard = '<span data-base-ui-focus-guard="" aria-hidden="true" tabindex="0"></span>';

  test('lets a hover hint sit outside the landmarks, by itself or as all a portal holds', () => {
    expect(isExemptAxeNode('region', draw('<div role="tooltip">Switch project</div>'))).toBe(true);
    expect(isExemptAxeNode('region', draw(`<div data-base-ui-portal="">${guard}<div><div role="tooltip">Switch project</div></div></div>`))).toBe(true);
  });

  test("counts neither the popup's own tabindex nor the focus guards as a control", () => {
    expect(isExemptAxeNode('region', draw(`<div data-base-ui-portal="">${guard}<div><div role="tooltip" tabindex="-1">About</div></div></div>`))).toBe(true);
  });

  test('still reports any other popup, and a portal that holds more than a hint', () => {
    for (const html of [
      '<div role="menu"><div role="menuitem">Delete</div></div>',
      '<div data-base-ui-portal=""><div role="menu">Delete</div></div>',
      '<div data-base-ui-portal=""><div role="tooltip">Hint</div><p>Stray text</p></div>',
      '<div data-base-ui-portal=""><div role="tooltip"><button>Undo</button></div></div>',
      '<div role="tooltip">Hint <button>Undo</button></div>',
      '<div data-base-ui-portal=""><div role="tooltip">Hint <span role="button" tabindex="0">Undo</span></div></div>',
      '<div data-base-ui-portal=""><div role="tooltip">Hint</div><img alt="Waveform"></div>',
      '<p>Stray text</p>',
    ])
      expect(isExemptAxeNode('region', draw(html)), html).toBe(false);
  });

  test("lets only the library's focus guards be hidden and focusable", () => {
    expect(isExemptAxeNode('aria-hidden-focus', draw(guard))).toBe(true);
    expect(isExemptAxeNode('aria-hidden-focus', draw('<div aria-hidden="true"><button>Save</button></div>'))).toBe(false);
  });

  test('exempts nothing from any other rule', () => {
    expect(isExemptAxeNode('color-contrast', draw('<div role="tooltip">Hint</div>'))).toBe(false);
  });
});
