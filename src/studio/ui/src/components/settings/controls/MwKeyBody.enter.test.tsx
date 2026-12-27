// @vitest-environment jsdom
// Enter in the key box does what Save key does (#3495).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { SettingsHostProvider, type SettingsHost } from '../row/SettingsHost';
import { MwKeyBody } from './MwKeyBody';

const KEY = '0b5c1a3e-7d2f-4e6a-9c8b-2f1e0d9c8b7a';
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

  const renderBody = (api = createMockApi()) =>
    render(
      <ApiProvider api={api}>
        <SettingsHostProvider value={host}>
          <MwKeyBody />
        </SettingsHostProvider>
      </ApiProvider>,
    );

  it('moves the focus to Test key after a save, and back to the box after Remove key (#4864)', async () => {
    renderBody();
    fireEvent.change(await screen.findByLabelText('Merriam-Webster key'), { target: { value: KEY } });
    const save = screen.getByRole('button', { name: 'Save key' });
    save.focus();
    fireEvent.click(save);
    const testKey = await screen.findByRole('button', { name: 'Test key' });
    await waitFor(() => expect(document.activeElement).toBe(testKey));
    const remove = screen.getByRole('button', { name: 'Remove key' });
    remove.focus();
    fireEvent.click(remove);
    const box = await screen.findByLabelText('Merriam-Webster key');
    await waitFor(() => expect(document.activeElement).toBe(box));
  });

  it('leaves the focus with a narrator who has gone on while the key is saved (#4864)', async () => {
    const api = createMockApi();
    let answer = () => {};
    const set = api.pronunciationOnlineKeySet.bind(api);
    vi.spyOn(api, 'pronunciationOnlineKeySet').mockImplementation((key) => new Promise<void>((resolve) => (answer = resolve)).then(() => set(key)));
    renderBody(api);
    const box = await screen.findByLabelText('Merriam-Webster key');
    box.focus();
    fireEvent.change(box, { target: { value: KEY } });
    fireEvent.keyDown(box, { key: 'Enter' });
    const about = screen.getByRole('button', { name: 'About online lookups' });
    fireEvent.keyDown(box, { key: 'Tab' });
    about.focus();
    answer();
    await screen.findByRole('button', { name: 'Test key' });
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement).toBe(about);
  });

  it('holds off the second Enter of a double press on what came in, after Save key and after Remove key (#4864)', async () => {
    const api = createMockApi();
    const lookup = vi.spyOn(api, 'pronunciationOnlineLookup');
    renderBody(api);
    fireEvent.change(await screen.findByLabelText('Merriam-Webster key'), { target: { value: KEY } });
    const save = screen.getByRole('button', { name: 'Save key' });
    save.focus();
    fireEvent.click(save);
    const testKey = await screen.findByRole('button', { name: 'Test key' });
    await waitFor(() => expect(document.activeElement).toBe(testKey));
    // `fireEvent` answers false once the key's default (the press) is stopped.
    expect(fireEvent.keyDown(testKey, { key: 'Enter' })).toBe(false);
    expect(lookup).not.toHaveBeenCalled();
    const remove = screen.getByRole('button', { name: 'Remove key' });
    remove.focus();
    fireEvent.click(remove);
    const box = await screen.findByLabelText('Merriam-Webster key');
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(fireEvent.keyDown(box, { key: ' ' })).toBe(true);
  });

  it.each([
    ['Save key', 'pronunciationOnlineKeySet'],
    ['Remove key', 'pronunciationOnlineKeyClear'],
  ] as const)('a second press on the busy %s still ends on what came in (#4864)', async (name, method) => {
    const api = createMockApi();
    if (name === 'Remove key') await api.pronunciationOnlineKeySet(KEY);
    let answer = () => {};
    const real = api[method].bind(api) as unknown as (key?: string) => Promise<void>;
    const call = vi
      .spyOn(api, method as 'pronunciationOnlineKeySet')
      .mockImplementation((key) => new Promise<void>((resolve) => (answer = resolve)).then(() => real(key)) as never);
    renderBody(api);
    if (name === 'Save key') fireEvent.change(await screen.findByLabelText('Merriam-Webster key'), { target: { value: KEY } });
    const button = await screen.findByRole('button', { name });
    button.focus();
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: 'Enter' });
    fireEvent.pointerDown(button);
    fireEvent.click(button);
    expect(call).toHaveBeenCalledTimes(1);
    answer();
    const next = () => (name === 'Save key' ? screen.getByRole('button', { name: 'Test key' }) : screen.getByLabelText('Merriam-Webster key'));
    await waitFor(() => expect(document.activeElement).toBe(next()));
  });

  it('keeps Remove key busy until the row shows the key gone, so it cannot run twice (#4864)', async () => {
    const api = createMockApi();
    await api.pronunciationOnlineKeySet(KEY);
    const clear = vi.spyOn(api, 'pronunciationOnlineKeyClear');
    renderBody(api);
    const remove = await screen.findByRole('button', { name: 'Remove key' });
    vi.spyOn(api, 'pronunciationOnlineKeyStatus').mockReturnValue(new Promise(() => {}));
    fireEvent.click(remove);
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve));
    expect(remove.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(remove);
    expect(clear).toHaveBeenCalledTimes(1);
  });
});
