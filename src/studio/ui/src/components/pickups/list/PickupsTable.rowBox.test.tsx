// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { OverlayProvider } from '../../../overlay/OverlayProvider';
import { TooltipProvider } from '../../primitives/Tooltip';
import { CHAPTERS, MIXED } from './pickupFixtures';
import { PickupsTable } from './PickupsTable';

// No row button opens a box today. This stands one in Show in DAW's place: drawn outside the row, as a popover is, its keys still reach the row
// through React.
vi.mock('../../engine/ShowInDaw', () => ({
  ShowInDawButton: ({ line }: { line: string }) => createPortal(<input aria-label={`Box for ${line}`} />, document.body),
}));

afterEach(cleanup);

describe('a box opened from a Pickups row', () => {
  it('keeps its own arrow keys: the line does not move (#4395)', () => {
    const none = vi.fn().mockResolvedValue(undefined);
    render(
      <ApiProvider api={createMockApi()}>
        <TooltipProvider>
          <OverlayProvider>
            <PickupsTable
              pickups={MIXED}
              read={{ kind: 'ready', readAt: 0 }}
              chapters={CHAPTERS}
              scope="all"
              currentChapterId="c1"
              chaptersToCheck={[]}
              onReload={none}
              onScope={none}
              onStep={none}
              onAdd={none}
              onSetIncluded={none}
              onSetDone={none}
              onRemove={none}
              onOpenInBooth={none}
              onOpenInScript={none}
              onGoToProof={none}
            />
          </OverlayProvider>
        </TooltipProvider>
      </ApiProvider>,
    );
    const box = screen.getAllByRole('textbox', { name: /^Box for/ })[0]!;
    box.focus();
    expect(fireEvent.keyDown(box, { key: 'ArrowDown' })).toBe(true);
    expect(document.activeElement).toBe(box);
  });
});
