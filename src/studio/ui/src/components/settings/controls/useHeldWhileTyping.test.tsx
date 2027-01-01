// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useHeldWhileTyping } from './useHeldWhileTyping';

afterEach(cleanup);

function Row() {
  const [answer, setAnswer] = useState('first');
  const held = useHeldWhileTyping(setAnswer);
  return (
    <>
      <div ref={held.box} onBlur={held.onBlur}>
        <input aria-label="Name" />
        <button type="button">Refresh</button>
        <output>{answer}</output>
      </div>
      <button type="button" onClick={() => held.show('second')}>
        Answer
      </button>
      <button type="button" onClick={() => held.show('third')}>
        Newer answer
      </button>
    </>
  );
}

describe('useHeldWhileTyping', () => {
  it('holds an answer while a name is typed, also when the keyboard goes on to a control of the row, and shows it once the row is left', async () => {
    render(<Row />);
    const name = screen.getByRole('textbox', { name: 'Name' });
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    const answer = () => fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    name.focus();
    answer();
    expect(screen.getByRole('status').textContent).toBe('first');
    fireEvent.blur(name, { relatedTarget: refresh });
    expect(screen.getByRole('status').textContent).toBe('first');
    fireEvent.blur(refresh, { relatedTarget: null });
    // Not while the keyboard is still leaving.
    expect(screen.getByRole('status').textContent).toBe('first');
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('second'));
  });

  it('never puts an older held answer over a newer one', async () => {
    render(<Row />);
    const name = screen.getByRole('textbox', { name: 'Name' });
    name.focus();
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    name.blur();
    fireEvent.click(screen.getByRole('button', { name: 'Newer answer' }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(screen.getByRole('status').textContent).toBe('third');
  });

  it('shows an answer at once when nothing is being typed', () => {
    render(<Row />);
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    expect(screen.getByRole('status').textContent).toBe('second');
  });
});
