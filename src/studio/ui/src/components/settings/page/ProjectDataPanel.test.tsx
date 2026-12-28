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
  async function askedTwice() {
    const user = userEvent.setup();
    const api = createMockApi({}, {});
    const end = { well: () => {}, badly: () => {} };
    const clear = vi.spyOn(api, 'clearProjectData').mockReturnValue(
      new Promise<void>((resolve, reject) => {
        end.well = resolve;
        end.badly = () => reject(new Error('the disk is full'));
      }),
    );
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
    return { again, end };
  }

  it('does not send a second clear, and closes when the first ends well', async () => {
    const { end } = await askedTwice();
    end.well();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('stays, to be tried again, when the first is refused', async () => {
    const { again, end } = await askedTwice();
    end.badly();
    await waitFor(() => expect(again.getAttribute('aria-disabled')).toBeNull());
    expect(screen.queryByRole('alertdialog')).not.toBeNull();
  });
});
