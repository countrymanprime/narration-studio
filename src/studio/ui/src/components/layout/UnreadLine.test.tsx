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
});
