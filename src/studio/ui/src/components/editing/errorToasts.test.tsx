// @vitest-environment jsdom
// Issue #4045, the Editing page's failures: each is one toast and nothing added to the page; where a control or a list has nothing to show
// it says why on itself, and a press that fails again is answered.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_CHAPTERS } from '../../api/mockFixtures';
import { overlay } from '../../overlay/overlayService';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { TooltipProvider } from '../primitives/Tooltip';
import { BackupsInspector } from './backups/BackupsInspector';
import { useBackupSettings } from './backups/useBackupSettings';
import { EditingCheckPanel } from './EditingCheckPanel';
import { RetryBar } from './stack/RetryBar';

let toast: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  toast = vi.spyOn(overlay, 'toast');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const said = (text: string) => toast.mock.calls.filter((call: unknown[]) => String(call[0]).includes(text));

describe('how retries are kept', () => {
  const bar = (api: ReturnType<typeof createMockApi>) =>
    render(
      <ApiProvider api={api}>
        <TooltipProvider>
          <RetryBar level="chapter" chapterId="c-0001" count={0} onStack={() => undefined} />
        </TooltipProvider>
      </ApiProvider>,
    );

  it('a choice that cannot be read is a toast with Retry, and the choices say why they are off', async () => {
    let fail = true;
    const real = createMockApi();
    bar({
      ...real,
      editingRetryModeGet: async (...args) => {
        if (fail) throw new Error('The record is locked.');
        return real.editingRetryModeGet(...args);
      },
    });
    await waitFor(() => expect(said('The record is locked.')).toHaveLength(1));
    expect(screen.queryByRole('alert')).toBeNull();
    const chip = () => document.querySelector('[data-retry-bar] [role="group"] button')!;
    expect(document.getElementById(chip().getAttribute('aria-describedby')!)?.textContent).toBe('How retries are kept could not be read.');
    fail = false;
    act(() => (said('The record is locked.')[0]![1] as { action: { onAction: () => void } }).action.onAction());
    await waitFor(() => expect(chip().getAttribute('aria-disabled')).toBeNull());
  });

  it('a refused save is said each time, not drawn beside the toggle', async () => {
    const real = createMockApi();
    bar({
      ...real,
      editingRetryModeSet: async () => {
        throw new Error('The record is read-only.');
      },
    });
    const other = await waitFor(() => {
      const chip = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-retry-bar] [role="group"] button')).find(
        (b) => b.getAttribute('aria-pressed') === 'false' && !b.getAttribute('aria-disabled'),
      );
      expect(chip).toBeTruthy();
      return chip!;
    });
    fireEvent.click(other);
    await waitFor(() => expect(said('read-only')).toHaveLength(1));
    fireEvent.click(other);
    await waitFor(() => expect(said('read-only')).toHaveLength(2));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the backup settings', () => {
  it('that cannot be read keep both boxes on the page, off, with a toast that reads them again', async () => {
    let fail = true;
    const real = createMockApi();
    function Host() {
      const settings = useBackupSettings();
      return <BackupsInspector settings={settings} gate={{ ok: true }} backup={null} chapterName="One" total={60} onRestore={() => {}} />;
    }
    render(
      <ApiProvider
        api={{
          ...real,
          settingsForScope: async (scope) => {
            if (fail) throw new Error('The settings file cannot be opened.');
            return real.settingsForScope(scope);
          },
        }}
      >
        <TooltipProvider>
          <Host />
        </TooltipProvider>
      </ApiProvider>,
    );
    const boxes = () => screen.getAllByRole('textbox') as HTMLInputElement[];
    expect(boxes()).toHaveLength(2);
    await waitFor(() => expect(said('cannot be opened')).toHaveLength(1));
    expect(boxes().every((box) => box.disabled && box.value === '')).toBe(true);
    fail = false;
    act(() => (said('cannot be opened')[0]![1] as { action: { onAction: () => void } }).action.onAction());
    await waitFor(() => expect(boxes().every((box) => !box.disabled && box.value !== '')).toBe(true));
  });
});

describe('the editing check’s last result', () => {
  it('that cannot be read is a toast and a line with Retry, never an empty result', async () => {
    let fail = true;
    const real = createMockApi();
    const api = {
      ...real,
      stageRecommendations: async () => ({ ...(await real.stageRecommendations()), chapters: [] }),
      editingCandidates: async (chapterId: string) => {
        if (fail) throw new Error('The findings file is locked.');
        return real.editingCandidates(chapterId);
      },
    };
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
            <TooltipProvider>
              <EditingCheckPanel chapter={WIRE_CHAPTERS[6]!} notify={vi.fn()} close={() => {}} />
            </TooltipProvider>
          </ChapterTrackStateProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText('The last check could not be read.')).toBeTruthy();
    expect(screen.queryByText('No candidates from the last scan.')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(said('The findings file is locked.')).toHaveLength(1);
    const retry = screen.getByRole('button', { name: 'Retry' });
    retry.focus();
    fireEvent.click(retry);
    // Failed again in the same words: said again, and the button is still there with the keyboard.
    await waitFor(() => expect(said('The findings file is locked.')).toHaveLength(2));
    expect(document.activeElement).toBe(retry);
    fail = false;
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByText('The last check could not be read.')).toBeNull());
  });
});
