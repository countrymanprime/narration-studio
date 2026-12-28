// @vitest-environment jsdom
// Issue #4045: a Retry on Script that works hands the keyboard to what came in, or to the group it stood in, never to the page.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { StudioProvider } from '../../../studio/StudioProvider';
import { TooltipProvider } from '../../primitives/Tooltip';
import { DefinitionBlock } from './rail/words/DefinitionBlock';
import { ThreadsTab } from './rail/threads/ThreadsTab';

afterEach(cleanup);

async function press(name: string) {
  const retry = await screen.findByRole('button', { name });
  retry.focus();
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole('button', { name })).toBeNull());
  await act(async () => {});
}

const inMain = (api: ReturnType<typeof createMockApi>, child: React.ReactNode) =>
  render(
    <ApiProvider api={api}>
      <StudioProvider>
        <TooltipProvider>
          <main tabIndex={-1}>{child}</main>
        </TooltipProvider>
      </StudioProvider>
    </ApiProvider>,
  );

describe('a Retry that works', () => {
  it('in Notes leaves the keyboard in the notes', async () => {
    let fail = true;
    const real = createMockApi();
    inMain(
      {
        ...real,
        marksList: async (...args: Parameters<typeof real.marksList>) => {
          if (fail) throw new Error('the file is locked');
          return real.marksList(...args);
        },
      },
      <ThreadsTab chapterId="chapter-1" lineOf={() => 'Line 1'} onShowInText={() => {}} />,
    );
    await screen.findByText('The notes could not be read.');
    fail = false;
    await press('Retry');
    const active = document.activeElement!;
    expect(active.tagName).not.toBe('MAIN');
    expect(active).not.toBe(document.body);
  });

  it('on a word’s dictionary leaves the keyboard on the answer', async () => {
    let fail = true;
    const real = createMockApi();
    inMain(
      {
        ...real,
        systemLookup: async (word: string) => {
          if (fail) throw new Error('the file is locked');
          return real.systemLookup(word);
        },
      },
      <DefinitionBlock word="rabbit" source="local" host={{ onlineDefinition: async () => ({ ok: false }) as never }} />,
    );
    await screen.findByText(/cannot be reached\./);
    fail = false;
    await press('Retry');
    const active = document.activeElement!;
    expect(active.tagName).not.toBe('MAIN');
    expect(active).not.toBe(document.body);
  });
});
