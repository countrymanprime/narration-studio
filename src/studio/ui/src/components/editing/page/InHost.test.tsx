// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { useEffect, useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InHost } from './InHost';

afterEach(cleanup);

const left = vi.fn();
/** Stands for the takes under a line: it has state of its own and something to do when it goes. */
function Child() {
  const [born] = useState(() => Math.random());
  useEffect(() => () => left(), []);
  return <button data-born={born}>held</button>;
}

function Page({ watch, row = 'a', gone = false }: { watch: number; row?: string; gone?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root}>
      {gone ? null : <p key={watch > 1 ? 'redrawn' : 'first'} data-row="a" />}
      <p data-row="b" />
      <InHost root={root} selector={`[data-row="${row}"]`} name="takes" watch={watch}>
        <Child />
      </InHost>
    </div>
  );
}

describe('InHost (#4110)', () => {
  it('keeps what it holds, and the keyboard on it, when the document is read again', () => {
    left.mockClear();
    const view = render(<Page watch={0} />);
    const button = screen.getByRole('button');
    button.focus();
    view.rerender(<Page watch={1} />);
    expect(screen.getByRole('button')).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(left).not.toHaveBeenCalled();
  });

  it('carries what it holds into a row that was drawn anew', () => {
    left.mockClear();
    const view = render(<Page watch={1} />);
    const born = screen.getByRole('button').dataset.born;
    view.rerender(<Page watch={2} />);
    const button = screen.getByRole('button');
    expect(button.dataset.born).toBe(born);
    expect(button.closest('[data-row]')?.getAttribute('data-row')).toBe('a');
    expect(left).not.toHaveBeenCalled();
  });

  it('starts over under another row, and lets go when the row or the page goes', () => {
    left.mockClear();
    const view = render(<Page watch={0} />);
    view.rerender(<Page watch={0} row="b" />);
    expect(left).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button').closest('[data-row]')?.getAttribute('data-row')).toBe('b');
    view.rerender(<Page watch={1} />);
    view.rerender(<Page watch={3} gone />);
    expect(screen.queryByRole('button')).toBeNull();
    view.unmount();
    expect(document.querySelector('[data-page-host]')).toBeNull();
  });
});
