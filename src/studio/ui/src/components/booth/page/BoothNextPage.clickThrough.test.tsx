// @vitest-environment jsdom
// The second click of the double click that opened the Booth changes nothing in it (#4276).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { createOverlayService } from '../../../overlay/overlayService';
import { createMockDawClient } from '../../../ports/daw';
import { forgetEchoClicks } from '../../primitives/echoGuard';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, newJournal, pageApi } from './testPage';

afterEach(() => {
  cleanup();
  forgetEchoClicks();
});

it('takes no press from the rest of a double click that began outside it, and takes a fresh one', () => {
  const onImport = vi.fn();
  const tree = (open: boolean) => (
    <BoothHost api={pageApi()} daw={createMockDawClient(DAW_SETUPS.reaper)} journal={newJournal()} overlay={createOverlayService()}>
      {open ? <BoothNextPage hasManuscript={false} navigate={vi.fn()} onImport={onImport} /> : <button type="button">Record in Booth</button>}
    </BoothHost>
  );
  const view = render(tree(false));
  fireEvent.click(screen.getByRole('button', { name: 'Record in Booth' }), { detail: 1 });
  view.rerender(tree(true));
  const inBooth = screen.getByRole('button', { name: /import/i });
  // The press is refused (its default, a word selection, too) and its click reaches nothing.
  expect(fireEvent.mouseDown(inBooth, { detail: 2 })).toBe(false);
  fireEvent.click(inBooth, { detail: 2 });
  expect(onImport).not.toHaveBeenCalled();
  expect(fireEvent.mouseDown(inBooth, { detail: 1 })).toBe(true);
  fireEvent.click(inBooth, { detail: 1 });
  expect(onImport).toHaveBeenCalledTimes(1);
  // A double click made inside the Booth is the narrator's own.
  expect(fireEvent.mouseDown(inBooth, { detail: 2 })).toBe(true);
});
