// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CardFinding } from './cardSelectors';
import { FindingRow } from './FindingRow';

afterEach(cleanup);

const said: CardFinding = {
  id: 'extra:p-1:5',
  source: 'gap',
  count: 'extra',
  type: 'Said twice',
  seconds: 6.3,
  text: '“the end”',
  suggested: 'Fix in edit',
  status: 'todo',
  paragraphId: 'p-1',
};
const row = (finding: CardFinding, editing?: string, routed = true) => {
  const ui = (
    <ul>
      <FindingRow finding={finding} busy={false} onAccept={vi.fn()} onIgnore={vi.fn()} {...(editing ? { editing } : {})} />
    </ul>
  );
  return render(routed ? <MemoryRouter>{ui}</MemoryRouter> : ui);
};

// Issue #2251 item 30: a line said twice is fixed on Editing, so its row links there.
describe('a said-twice row', () => {
  it('links to the line on Editing', () => {
    row(said, '/editing/c-1?passage=p-1');
    const link = screen.getByRole('link', { name: 'Open in Editing: Said twice at 00:00:06.300' });
    expect(link.getAttribute('href')).toBe('/editing/c-1?passage=p-1');
    expect(link.textContent).toBe('Open in Editing');
  });

  // A retake can be paragraphs long (#5114): the row shows its ends, a screen reader hears the row and then the whole of it.
  it('keeps the sentence as the text of a shortened row, with the whole quotation besides it', () => {
    const whole = Array.from({ length: 200 }, (_, n) => `w${n}`).join(' ');
    row({ ...said, text: 'Read again after the last audio: “w0 … w199”', full: whole });
    const shown = screen.getByText('Read again after the last audio: “w0 … w199”');
    expect(shown.getAttribute('aria-label')).toBeNull();
    expect(shown.getAttribute('tabindex')).toBe('0');
    expect(screen.getByRole('listitem').textContent).toContain(`The whole quotation: ${whole}`);
  });

  it('draws no link without one, or outside a router (a story, a unit test)', () => {
    row({ ...said, paragraphId: undefined });
    expect(screen.queryByRole('link')).toBeNull();
    cleanup();
    row(said, '/editing/c-1?passage=p-1', false);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
