// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScriptColumns, type Drawer } from './ScriptColumns';

afterEach(cleanup);

function mount(drawer: Drawer, onClose = vi.fn()) {
  render(
    <div>
      <aside>
        <nav aria-label="Primary navigation">
          <a href="#nav">Production</a>
        </nav>
      </aside>
      <button aria-expanded={drawer === 'ch'}>Chapters</button>
      <ScriptColumns drawer={drawer} onClose={onClose} chapters={<button>Chapter one</button>} reader={<p>Reader</p>} rail={<button>Rail tool</button>} />
      <div role="menu" data-base-ui-portal="">
        <button>Menu from the drawer</button>
      </div>
    </div>,
  );
  return onClose;
}

describe('ScriptColumns drawers', () => {
  it('draw inside the columns, not fixed to the viewport, so they never cover the navigation rail', () => {
    mount('ch');
    const panel = document.querySelector('[data-panel="chapters"]') as HTMLElement;
    expect(panel.className).not.toMatch(/\bfixed\b|max-\[1179px\]:fixed/);
    expect(panel.className).toContain('max-[1180px]:absolute');
    expect((document.querySelector('[data-scrim]') as HTMLElement).className).not.toContain('fixed');
  });

  it('close on a press anywhere outside, the navigation rail included', () => {
    const onClose = mount('ch');
    fireEvent.pointerDown(screen.getByRole('link', { name: 'Production' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stay open for a press inside the panel, on a menu drawn from it, and on the button that toggles them', () => {
    const onClose = mount('ch');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Chapter one' }));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Menu from the drawer' }));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Chapters' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('listen for outside presses only while a drawer is open', () => {
    const onClose = mount(null);
    fireEvent.pointerDown(screen.getByRole('link', { name: 'Production' }));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('a drawer that is shut is inert, so a press on it as it slides out is stopped (#4650)', () => {
  const panel = (name: 'chapters' | 'rail') => document.querySelector(`[data-panel="${name}"]`)!;
  const narrowWindow = () => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  afterEach(() => vi.unstubAllGlobals());

  it('both drawers while shut, neither while open', () => {
    narrowWindow();
    mount(null);
    expect([panel('chapters').hasAttribute('inert'), panel('rail').hasAttribute('inert')]).toEqual([true, true]);
    cleanup();
    mount('ch');
    expect([panel('chapters').hasAttribute('inert'), panel('rail').hasAttribute('inert')]).toEqual([false, true]);
  });

  it('never a column beside the text', () => {
    mount(null);
    expect([panel('chapters').hasAttribute('inert'), panel('rail').hasAttribute('inert')]).toEqual([false, false]);
  });
});
