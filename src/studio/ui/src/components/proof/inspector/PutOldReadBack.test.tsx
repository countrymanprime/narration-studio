// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { overlay } from '../../../overlay/overlayService';
import type { Finding } from '../../../types';
import { PutOldReadBack } from './PutOldReadBack';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const finding = { id: 'f1', manuscript: { chapter_id: 'c1' } } as Finding;

function mount(api = createMockApi()) {
  const onDone = vi.fn();
  const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
  render(
    <ApiProvider api={api}>
      <PutOldReadBack finding={finding} disabled={false} onDone={onDone} />
    </ApiProvider>,
  );
  const press = () => act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Put the old read back' })));
  return { api, onDone, toast, press };
}

describe('Put the old read back', () => {
  it('asks the host for this note’s retake, says what it answered and has the note read again', async () => {
    const api = createMockApi();
    await api.dawUseRetake('c1', 'f1');
    const restore = vi.spyOn(api, 'dawRestoreRetake');
    const m = mount(api);
    await m.press();
    expect(restore).toHaveBeenCalledWith('c1', 'f1');
    expect(m.toast.mock.calls[0]![0]).toContain('The old read is back in its place.');
    expect(m.onDone).toHaveBeenCalled();
  });

  it('says a refusal and leaves the note as it is', async () => {
    const m = mount();
    await m.press();
    expect(m.toast).toHaveBeenCalledWith("This retake is not in the old read's place, so there is nothing to put back.", { tone: 'error' });
    expect(m.onDone).not.toHaveBeenCalled();
  });
});
