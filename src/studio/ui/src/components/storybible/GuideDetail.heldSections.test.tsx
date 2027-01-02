// @vitest-environment jsdom
// #4060: an entry's lower sections (Relationships, Appears in) are drawn once, when the types and the speaker's three reads have answered.
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_ENTITIES } from '../../api/mockFixtures';
import { GuideDetail } from './GuideDetail';

afterEach(cleanup);

function open(api: ReturnType<typeof createMockApi>) {
  render(
    <ApiProvider api={api}>
      <MemoryRouter>
        <GuideDetail
          entity={WIRE_ENTITIES.find((row) => row.id === 'alice')!}
          entities={WIRE_ENTITIES}
          reload={vi.fn().mockResolvedValue(undefined)}
          notify={vi.fn()}
          goToManuscript={vi.fn()}
        />
      </MemoryRouter>
    </ApiProvider>,
  );
}

const held = () => document.querySelectorAll('[data-entry-held]').length > 0;

/** A read of the mock host that answers only when `answer` is called. */
function holdRead<K extends 'guideTypes' | 'guideDialogueCues'>(api: ReturnType<typeof createMockApi>, name: K) {
  const real = api[name].bind(api) as () => Promise<never>;
  let answer: () => void = () => undefined;
  const asked = new Promise<void>((resolve) => (answer = resolve));
  vi.spyOn(api, name).mockImplementation((() => asked.then(real)) as never);
  return () => answer();
}

describe("an entry's held sections", () => {
  it('stay held while the types are unread, and then until the dialogue cues answer', async () => {
    const api = createMockApi();
    const types = holdRead(api, 'guideTypes');
    const cues = holdRead(api, 'guideDialogueCues');
    open(api);
    expect(held()).toBe(true);
    types();
    await waitFor(() => expect(api.guideDialogueCues).toHaveBeenCalled());
    expect(held()).toBe(true);
    cues();
    await waitFor(() => expect(held()).toBe(false));
  });

  it('do not wait on types that could not be read', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'guideTypes').mockRejectedValue(new Error('no types'));
    open(api);
    await waitFor(() => expect(held()).toBe(false), { timeout: 1_000 });
  });

  it('are drawn when a read fails', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'guideDialogueCues').mockRejectedValue(new Error('no cues'));
    vi.spyOn(api, 'characterReferences').mockRejectedValue(new Error('no clips'));
    open(api);
    expect(held()).toBe(true);
    // Well inside SECTIONS_WAIT_MS, so it is the failed reads that answered, not the wait running out.
    await waitFor(() => expect(held()).toBe(false), { timeout: 1_000 });
  });
});
