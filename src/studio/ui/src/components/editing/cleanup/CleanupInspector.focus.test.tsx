// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../../primitives/Tooltip';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { CleanupInspector } from './CleanupInspector';

afterEach(cleanup);

const api = createMockApi();
const props: ComponentProps<typeof CleanupInspector> = {
  kind: 'clicks',
  open: 2,
  fixed: 0,
  params: {},
  advanced: false,
  onAdvanced: vi.fn(),
  onLevel: vi.fn(),
  onParam: vi.fn(),
  noiseFloor: { ok: false, reason: 'not measured' },
  preview: null,
  previewNote: null,
  dawReason: null,
  selected: 2,
  busy: false,
  onPreview: vi.fn(),
  onStopPreview: vi.fn(),
  onApply: vi.fn(),
  repairTools: null,
};

const view = (over: Partial<typeof props>) => (
  <ApiProvider api={api}>
    <TooltipProvider>
      <div id="drawer">
        <button role="tab" aria-selected="true">
          Clean up
        </button>
      </div>
      <CleanupInspector {...props} {...over} />
    </TooltipProvider>
  </ApiProvider>
);

// Apply switches itself off once nothing is chosen (#4513).
describe('focus after Apply', () => {
  it('goes to the drawer’s tab once everything chosen is applied', () => {
    const { rerender } = render(view({}));
    const apply = screen.getByRole('button', { name: 'Apply to 2 selected' });
    apply.focus();
    fireEvent.click(apply);
    rerender(view({ busy: true }));
    expect(document.activeElement).toBe(apply);
    rerender(view({ selected: 0 }));
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Clean up' }));
  });

  it('stays on Apply when it fails', () => {
    const { rerender } = render(view({}));
    const apply = screen.getByRole('button', { name: 'Apply to 2 selected' });
    apply.focus();
    fireEvent.click(apply);
    rerender(view({ busy: true }));
    rerender(view({}));
    expect(document.activeElement).toBe(apply);
  });
});
