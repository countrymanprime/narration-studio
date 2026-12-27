// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '../primitives/Tooltip';
import { UnreadLine } from './UnreadLine';

afterEach(cleanup);

/** A Settings row whose read answers on the press the test says it does. */
function Row({ answers, withControl }: { answers: boolean; withControl: boolean }) {
  const [read, setRead] = useState(false);
  return (
    <TooltipProvider>
      <div data-row="x" tabIndex={-1}>
        <button type="button" data-help-button>
          About
        </button>
        <div>
          {read ? (
            <div>
              {withControl && <input aria-label="Name" />}
              <span>Here it is.</span>
            </div>
          ) : (
            <UnreadLine failed reading="Reading…" unread="Nothing to show." retry={async () => setRead(answers)} />
          )}
          <button type="button">Edit</button>
        </div>
      </div>
    </TooltipProvider>
  );
}

/** A caller that clears its failure while it reads, as the marks store does. */
function ClearingRow() {
  const [failed, setFailed] = useState(true);
  const retry = async () => {
    setFailed(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    setFailed(true);
  };
  return (
    <TooltipProvider>
      <UnreadLine failed={failed} reading="Reading…" unread="Nothing to show." retry={retry} />
    </TooltipProvider>
  );
}

function press() {
  const retry = screen.getByRole('button', { name: 'Retry' });
  retry.focus();
  fireEvent.click(retry);
  return retry;
}

describe('UnreadLine', () => {
  it('moves focus to the first control that came in', async () => {
    render(<Row answers withControl />);
    press();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Name')));
  });

  it('moves focus to the row’s "?" when nothing with a control came in', async () => {
    render(<Row answers withControl={false} />);
    press();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'About' })));
  });

  it('leaves focus on Retry when the read fails again, busy while it is out', async () => {
    render(<Row answers={false} withControl />);
    const retry = press();
    expect(retry.getAttribute('aria-busy')).toBe('true');
    await waitFor(() => expect(retry.getAttribute('aria-busy')).toBeNull());
    expect(document.activeElement).toBe(retry);
  });

  it('keeps its Retry, and the focus on it, when the caller clears the failure while it reads', async () => {
    render(<ClearingRow />);
    const retry = press();
    expect(screen.getByText('Nothing to show.')).toBeTruthy();
    expect(retry.isConnected).toBe(true);
    await waitFor(() => expect(retry.getAttribute('aria-busy')).toBeNull());
    expect(document.activeElement).toBe(retry);
  });
});
