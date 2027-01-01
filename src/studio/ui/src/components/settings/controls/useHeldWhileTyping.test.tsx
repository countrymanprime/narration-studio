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
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('second'));
  });

  it('shows an answer at once when nothing is being typed', () => {
    render(<Row />);
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    expect(screen.getByRole('status').textContent).toBe('second');
  });
});
