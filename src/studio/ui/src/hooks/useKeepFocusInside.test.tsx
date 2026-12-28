// @vitest-environment jsdom
// Focus stays in a panel whose controls are replaced or switched off by what they do, and only when the narrator did not move it (#4468).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useKeepFocusInside } from './useKeepFocusInside';

const gives = vi.hoisted(() => ({ page: false }));
vi.mock('./useGiveBackUnclickedPress', () => ({ clickGivesThePageTheKeyboard: () => gives.page }));

afterEach(cleanup);

function Panel({ names, off = '', grouped = false }: { names: string[]; off?: string; grouped?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useKeepFocusInside(ref);
  const buttons = names.map((name) => (
    <button key={name} type="button" disabled={name === off}>
      {name}
    </button>
  ));
  return (
    <>
      <button type="button">Outside</button>
      <div ref={ref}>
        {grouped ? (
          <div role="group" aria-label="Decisions">
            {buttons}
          </div>
        ) : (
          buttons
        )}
      </div>
    </>
  );
}

const button = (name: string) => screen.getByRole('button', { name });
/** The observer answers in a microtask. */
const settled = () => act(async () => {});
const focus = (name: string) => act(() => button(name).focus());

describe('useKeepFocusInside', () => {
  // The keyboard can be there before the hook listens (#5015): autoFocus lands as the panel is drawn, ahead of its effects.
  it('keeps the keyboard of a control that had it before it began to listen', async () => {
    function Early({ name }: { name: string }) {
      const ref = useRef<HTMLDivElement>(null);
      useKeepFocusInside(ref);
      return (
        <div ref={ref}>
          <button key={name} type="button" autoFocus={name === 'Download'}>
            {name}
          </button>
        </div>
      );
    }
    const view = render(<Early name="Download" />);
    expect(document.activeElement).toBe(button('Download'));
    view.rerender(<Early name="Cancel" />);
    await settled();
    expect(document.activeElement).toBe(button('Cancel'));
  });

  // Where Space plays, a click gives the keyboard back to a box, and the same click can take the box away (#4932).
  it('leaves the page the keyboard when a text box goes with what a click did, then and at the next change', async () => {
    function WithBox({ box, names }: { box: boolean; names: string[] }) {
      const ref = useRef<HTMLDivElement>(null);
      useKeepFocusInside(ref);
      return (
        <div ref={ref}>
          {box && <input aria-label="Note" />}
          {names.map((name) => (
            <button key={name} type="button">
              {name}
            </button>
          ))}
        </div>
      );
    }
    const view = render(<WithBox box names={['One']} />);
    act(() => screen.getByRole('textbox').focus());
    gives.page = true;
    view.rerender(<WithBox box={false} names={['One']} />);
    await settled();
    expect(document.activeElement).toBe(document.body);
    // A key later the click no longer counts, and nothing is held for the change that follows.
    gives.page = false;
    view.rerender(<WithBox box={false} names={['One', 'Two']} />);
    await settled();
    expect(document.activeElement).toBe(document.body);
  });

  it('moves to the same-named button of the same group when the pressed one is replaced', async () => {
    const view = render(<Panel grouped names={['One', 'Two']} />);
    focus('Two');
    view.rerender(<Panel grouped names={['Other', 'Three']} />);
    await settled();
    expect(document.activeElement).toBe(button('Other'));
  });

  it('waits for a button switched off while saving, and comes back to it', async () => {
    const view = render(<Panel names={['One', 'Two']} />);
    focus('Two');
    view.rerender(<Panel names={['One', 'Two']} off="Two" />);
    act(() => button('Two').blur());
    await settled();
    expect(document.activeElement).toBe(document.body);
    view.rerender(<Panel names={['One', 'Two']} />);
    await settled();
    expect(document.activeElement).toBe(button('Two'));
  });

  it('leaves focus alone once the narrator has gone elsewhere, seen at the next change', async () => {
    const view = render(<Panel names={['One']} />);
    focus('One');
    act(() => button('Outside').focus());
    view.rerender(<Panel names={['Two']} />);
    await settled();
    expect(document.activeElement).toBe(button('Outside'));
  });

  it('has nothing to do with no button left', async () => {
    const view = render(<Panel names={['One']} />);
    focus('One');
    view.rerender(<Panel names={[]} />);
    await settled();
    expect(document.activeElement).toBe(document.body);
  });

  // jsdom lays nothing out, so with `elementFromPoint` there every control reads as out of sight, as one under a bar does (#4446).
  it.each([
    ['keeps the control it moved to in view while the panel fills in', false, 2],
    ['stops once a key is pressed: the scroll is the narrator’s from then on', true, 1],
  ])('%s', async (_said, pressed, scrolls) => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    document.elementFromPoint = () => null;
    try {
      const view = render(<Panel grouped names={['One', 'Two']} />);
      focus('Two');
      view.rerender(<Panel grouped names={['Other', 'Three']} />);
      await settled();
      if (pressed) fireEvent.keyDown(document.body, { key: 'PageDown' });
      view.rerender(<Panel grouped names={['Other', 'Three', 'Four']} />);
      await settled();
      expect(scroll).toHaveBeenCalledTimes(scrolls);
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      delete (document as { elementFromPoint?: unknown }).elementFromPoint;
    }
  });
});
