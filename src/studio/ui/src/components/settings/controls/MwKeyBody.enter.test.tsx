// @vitest-environment jsdom
// Enter in the key box does what Save key does (#3495).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { SettingsHostProvider, type SettingsHost } from '../row/SettingsHost';
import { MwKeyBody } from './MwKeyBody';

const host = { notify: vi.fn() } as unknown as SettingsHost;

afterEach(cleanup);

describe('the Merriam-Webster key box', () => {
  it('saves the key at Enter, and does nothing with an empty box', async () => {
    const api = createMockApi();
    const set = vi.spyOn(api, 'pronunciationOnlineKeySet');
    render(
      <ApiProvider api={api}>
        <SettingsHostProvider value={host}>
          <MwKeyBody />
        </SettingsHostProvider>
      </ApiProvider>,
    );
    const box = await screen.findByLabelText('Merriam-Webster key');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(set).not.toHaveBeenCalled();
    expect(host.notify).toHaveBeenLastCalledWith('Type or paste your key first.');
    fireEvent.change(box, { target: { value: 'a-key' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(set).toHaveBeenCalledWith('a-key'));
  });

  it('keeps the focus in the box while the key is being saved', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'pronunciationOnlineKeySet').mockReturnValue(new Promise(() => {}));
    render(
      <ApiProvider api={api}>
        <SettingsHostProvider value={host}>
          <MwKeyBody />
        </SettingsHostProvider>
      </ApiProvider>,
    );
    const box = (await screen.findByLabelText('Merriam-Webster key')) as HTMLInputElement;
    box.focus();
    fireEvent.change(box, { target: { value: 'a-key' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(box.readOnly).toBe(true));
    expect(box.disabled).toBe(false);
    expect(document.activeElement).toBe(box);
  });
});
