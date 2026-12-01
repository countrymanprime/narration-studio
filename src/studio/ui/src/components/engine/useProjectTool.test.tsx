// @vitest-environment jsdom
// The one projection of the project's tool: the choice names it; until a read has succeeded the link's `chosen` stands in, then the capability report's tool.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import type { AudacityLink, DawChoice } from '../../api/contracts/daw';
import { createMockApi } from '../../api/mockApi';
import { useAudacityLink } from './useAudacityLink';
import { useAudacityProject, useCurrentProjectTool, useProjectTool } from './useProjectTool';

afterEach(cleanup);

const never = <T,>() => new Promise<T>(() => {});

async function parts() {
  const base = createMockApi();
  return { link: await base.audacityLink(), choice: await base.dawChoice() };
}

function render(overrides: Parameters<typeof createMockApi>[0], seed: Parameters<typeof createMockApi>[1] = {}) {
  const api = createMockApi(overrides, seed);
  const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
  return renderHook(
    () => {
      const view = useAudacityLink();
      return { tool: useProjectTool(view), project: useAudacityProject(view) };
    },
    { wrapper },
  );
}

describe('useProjectTool', () => {
  it('uses the link’s chosen while the choice read fails or has not answered, and the report after that', async () => {
    const { link } = await parts();
    const failed = render(
      { dawChoice: () => Promise.reject(new Error('no answer')), audacityLink: async () => ({ ...link, chosen: true }) },
      { daw: { daw: 'REAPER' } },
    );
    await waitFor(() => expect(failed.result.current.tool).toBe('Audacity'));
    cleanup();
    const pending = render({ dawChoice: () => never<DawChoice>(), audacityLink: async () => ({ ...link, chosen: true }) }, { daw: { daw: 'REAPER' } });
    await waitFor(() => expect(pending.result.current.tool).toBe('Audacity'));
    cleanup();
    const report = render({ dawChoice: () => never<DawChoice>(), audacityLink: async () => ({ ...link, chosen: false }) }, { daw: { daw: 'REAPER' } });
    await waitFor(() => expect(report.result.current.tool).toBe('REAPER'));
  });

  it('lets the project’s choice win over a link that still says chosen', async () => {
    const { link, choice } = await parts();
    const hook = render(
      { dawChoice: async () => ({ ...choice, daw: 'REAPER', hasProject: true }), audacityLink: async () => ({ ...link, chosen: true }) },
      { daw: { daw: 'REAPER' } },
    );
    await waitFor(() => expect(hook.result.current.tool).toBe('REAPER'));
  });

  it('an Audacity project whose link is not chosen yet has no state of its own to word: it is "not running", as the header says', async () => {
    const { link, choice } = await parts();
    const api = createMockApi(
      {
        dawChoice: async () => ({ ...choice, daw: 'Audacity', hasProject: true }),
        audacityLink: async () => ({ ...link, chosen: false, state: 'answering', linked: true }),
      },
      { daw: { daw: 'REAPER' } },
    );
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const hook = renderHook(() => useCurrentProjectTool(), { wrapper });
    await waitFor(() => expect(hook.result.current.tool).toBe('Audacity'));
    await act(async () => {});
    expect(hook.result.current.facts).toEqual({ status: 'not_running' });
  });

  it('is not Audacity when the choice says REAPER or the built-in recorder, though the link says chosen', async () => {
    const { link, choice } = await parts();
    for (const daw of ['REAPER', 'Built-in'] as const) {
      const hook = render(
        { dawChoice: async () => ({ ...choice, daw, hasProject: true }), audacityLink: async () => ({ ...link, chosen: true }) },
        { daw: { daw: 'REAPER' } },
      );
      await waitFor(() => expect(hook.result.current.tool).toBe(daw));
      expect(hook.result.current.project.forAudacity).toBe(false);
      cleanup();
    }
  });
});

describe('useAudacityProject.known', () => {
  const state = (hook: ReturnType<typeof render>) => hook.result.current.project.known;

  it('is false while neither the choice nor the link has answered, and true once either has, or the link has failed', async () => {
    const { link, choice } = await parts();
    const neither = render({ dawChoice: () => never<DawChoice>(), audacityLink: () => never<AudacityLink>() });
    await act(async () => {});
    expect(state(neither)).toBe(false);
    cleanup();
    const choiceOnly = render({ dawChoice: async () => choice, audacityLink: () => never<AudacityLink>() });
    await waitFor(() => expect(state(choiceOnly)).toBe(true));
    cleanup();
    const linkOnly = render({ dawChoice: () => never<DawChoice>(), audacityLink: async () => link });
    await waitFor(() => expect(state(linkOnly)).toBe(true));
    cleanup();
    const linkFailed = render({ dawChoice: () => never<DawChoice>(), audacityLink: () => Promise.reject(new Error('no answer')) });
    await waitFor(() => expect(state(linkFailed)).toBe(true));
  });
});
