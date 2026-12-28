// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { ClearProjectData } from './ProjectDataPanel';

afterEach(cleanup);

// #4972: the button is drawn anew when Settings is opened again, and must still know the first clear has not answered.
describe('ClearProjectData asked again while the first is out', () => {
  it('does not send a second clear', async () => {
    const user = userEvent.setup();
    const api = createMockApi({}, {});
    const clear = vi.spyOn(api, 'clearProjectData').mockReturnValue(new Promise(() => {}));
    const panel = (
      <ApiProvider api={api}>
        <ClearProjectData notify={vi.fn()} onProjectDataCleared={vi.fn()} label="Clear derived data…" />
      </ApiProvider>
    );
    const ask = async () => {
      render(panel);
      await user.click(screen.getByRole('button', { name: 'Clear derived data…' }));
      return screen.findByRole('button', { name: 'Clear project data' });
    };
    await user.click(await ask());
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    cleanup();
    const again = await ask();
    expect(again.getAttribute('aria-disabled')).toBe('true');
    await user.click(again);
    expect(clear).toHaveBeenCalledTimes(1);
  });
});
