// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useQueueFocus, type QueueRow } from './useQueueFocus';

afterEach(cleanup);

const A: QueueRow = { id: 'a', loose: false };
const B: QueueRow = { id: 'b', loose: false };

function Probe({ queue, version, open, held = false }: { queue: readonly QueueRow[]; version: number; open: (row: QueueRow) => void; held?: boolean }) {
  const detail = useRef<HTMLDivElement>(null);
  const { pressed, typed } = useQueueFocus({ queue, current: queue[0], version, open, detail, held: () => held });
  return (
    <>
      <input aria-label="Search entries" />
      <table>
        <tbody>
          {queue.map((row) => (
            <tr key={row.id} data-entry-id={row.id} tabIndex={-1} />
          ))}
        </tbody>
      </table>
      <div ref={detail} onClickCapture={pressed} onInputCapture={typed}>
        <textarea aria-label="Description" />
        <button data-sug-accept="">Accept</button>
      </div>
    </>
  );
}

describe('useQueueFocus', () => {
  it('opens the next row when the open one leaves the queue', () => {
    const open = vi.fn();
    const view = render(<Probe queue={[A, B]} version={0} open={open} />);
    fireEvent.click(view.getByRole('button'));
    view.rerender(<Probe queue={[B]} version={1} open={open} />);
    expect(open).toHaveBeenCalledWith(B);
  });

  it('moves nothing when the narrator has gone to the search box before a slow answer', () => {
    const open = vi.fn();
    const view = render(<Probe queue={[A, B]} version={0} open={open} />);
    fireEvent.click(view.getByRole('button'));
    const search = view.getByRole('textbox', { name: 'Search entries' });
    fireEvent.mouseDown(search);
    search.focus();
    view.rerender(<Probe queue={[B]} version={1} open={open} />);
    expect(open).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(search);
  });

  it('stays on the entry and goes to the typed box while text is held (#4751)', () => {
    const open = vi.fn();
    const view = render(<Probe queue={[A, B]} version={0} open={open} held />);
    const box = view.getByRole('textbox', { name: 'Description' });
    fireEvent.input(box, { target: { value: 'typed' } });
    fireEvent.mouseDown(view.getByRole('button'));
    fireEvent.click(view.getByRole('button'));
    view.rerender(<Probe queue={[B]} version={1} open={open} held />);
    expect(open).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(box);
  });

  it('passes over a box emptied since, and falls back to the text box when nothing was typed (#4751)', () => {
    const open = vi.fn();
    const view = render(<Probe queue={[A, B]} version={0} open={open} held />);
    fireEvent.mouseDown(view.getByRole('button'));
    fireEvent.click(view.getByRole('button'));
    view.rerender(<Probe queue={[B]} version={1} open={open} held />);
    expect(document.activeElement).toBe(view.getByRole('textbox', { name: 'Description' }));
  });

  it('forgets the press once an answer leaves the row in the queue', () => {
    const open = vi.fn();
    const view = render(<Probe queue={[A, B]} version={0} open={open} />);
    fireEvent.click(view.getByRole('button'));
    view.rerender(<Probe queue={[A, B]} version={1} open={open} />);
    view.rerender(<Probe queue={[B]} version={2} open={open} />);
    expect(open).not.toHaveBeenCalled();
  });
});
