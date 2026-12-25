// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { focusHoldingKeys } from './focusIsLost';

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
