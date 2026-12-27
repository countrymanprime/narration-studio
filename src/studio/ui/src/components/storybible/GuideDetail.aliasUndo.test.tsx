// @vitest-environment jsdom
// A removed name comes back with everything it had, by one Undo (#4531).
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useCallback, useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { overlay } from '../../overlay/overlayService';
import type { GuideEntity } from '../../types';
import { GuideDetail } from './GuideDetail';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function removeFirstName() {
  const api = createMockApi();
  const before = await api.guideEntities();
  const entity = before.find((row) => row.aliases.length > 0)!;
  const name = entity.aliases[0]!.text;
  const offered = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
  const notify = vi.fn();
  render(
    <ApiProvider api={api}>
      <GuideDetail entity={entity} entities={before} reload={vi.fn().mockResolvedValue(undefined)} notify={notify} goToManuscript={vi.fn()} />
    </ApiProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
  fireEvent.click(screen.getByRole('button', { name: `Remove alias ${name}` }), { detail: 1 });
  await waitFor(() => expect(offered).toHaveBeenCalledOnce());
  return { api, before, entity, name, offered, notify, undo: offered.mock.calls[0]![1] };
}

describe('undo of a removed name', () => {
  it('puts the name back in its place with everything it had', async () => {
    const { api, before, entity, name, offered, undo } = await removeFirstName();
    expect(offered.mock.calls[0]![0]).toBe(`Removed “${name}”.`);
    expect((await api.guideEntities()).find((row) => row.id === entity.id)!.aliases.map((alias) => alias.text)).not.toContain(name);
    await act(async () => void (await undo()));
    expect(await api.guideEntities()).toEqual(before);
  });

  it('says it was not put back, and lets the step go, once the name is there again', async () => {
    const { api, entity, name, undo } = await removeFirstName();
    await api.guideEdit(entity.id, { aliases: name });
    expect(await undo()).toMatchObject({ ok: false, refusal: { reason: `“${name}” was not put back: it is already in the list.` } });
    expect(await undo()).toMatchObject({ ok: false, refusal: { code: 'already-undone' } });
  });

  it('lets the step go once the entry is deleted', async () => {
    const { api, entity, name, undo } = await removeFirstName();
    await api.guideDelete(entity.id);
    expect(await undo()).toMatchObject({ ok: false, refusal: { reason: `“${name}” was not put back: the entry is no longer in the Story Bible.` } });
    expect(await undo()).toMatchObject({ ok: false, refusal: { code: 'already-undone' } });
  });

  it('keeps the step while another entry has the name', async () => {
    const { api, before, entity, name, undo } = await removeFirstName();
    const other = before.find((row) => row.id !== entity.id)!;
    await api.guideEdit(other.id, { aliases: name });
    const refused = { ok: false, refusal: { code: 'host_refused', reason: `“${name}” was not put back: “${other.canonical_name}” has that name now.` } };
    expect(await undo()).toMatchObject(refused);
    expect(await undo()).toMatchObject(refused);
  });

  it('keeps the step when the refusal can be put right', async () => {
    const { api, name, undo } = await removeFirstName();
    vi.spyOn(api, 'guideAliasRestore').mockRejectedValue(new Error('the entry is locked. Unlock it and undo again.'));
    const refused = { ok: false, refusal: { code: 'host_refused', reason: `“${name}” was not put back: the entry is locked. Unlock it and undo again.` } };
    expect(await undo()).toMatchObject(refused);
    expect(await undo()).toMatchObject(refused);
  });

  it('says the name was not removed when the host refuses, and offers no Undo', async () => {
    const api = createMockApi();
    const entities = await api.guideEntities();
    const entity = entities.find((row) => row.aliases.length > 0)!;
    vi.spyOn(api, 'guideAliasRemove').mockRejectedValue(new Error('the file is in use'));
    const offered = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const notify = vi.fn();
    render(
      <ApiProvider api={api}>
        <GuideDetail entity={entity} entities={entities} reload={vi.fn().mockResolvedValue(undefined)} notify={notify} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    fireEvent.click(screen.getByRole('button', { name: `Remove alias ${entity.aliases[0]!.text}` }), { detail: 1 });
    await waitFor(() => expect(notify).toHaveBeenCalledWith(`“${entity.aliases[0]!.text}” was not removed: the file is in use`, 'error'));
    expect(offered).not.toHaveBeenCalled();
  });

  it('names the entry too when the refusal comes after the narrator has left it', async () => {
    const api = createMockApi();
    const entities = await api.guideEntities();
    const entity = entities.find((row) => row.aliases.length > 0)!;
    let refuse!: (error: Error) => void;
    vi.spyOn(api, 'guideAliasRemove').mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
    const notify = vi.fn();
    const view = render(
      <ApiProvider api={api}>
        <GuideDetail entity={entity} entities={entities} reload={vi.fn().mockResolvedValue(undefined)} notify={notify} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    fireEvent.click(screen.getByRole('button', { name: `Remove alias ${entity.aliases[0]!.text}` }), { detail: 1 });
    view.unmount();
    await act(async () => refuse(new Error('the file is in use')));
    await waitFor(() => expect(notify).toHaveBeenCalled());
    expect(notify.mock.calls[0]![0]).toContain(entity.canonical_name);
    expect(notify.mock.calls[0]![0]).toContain('was not removed: the file is in use');
  });

  // Removed by keyboard, put back by Ctrl+Z: the rows after it are the same rows, so the focus and anything typed in them stay.
  it('leaves the rows after it as they were when a name comes back', async () => {
    const api = createMockApi();
    const all = await api.guideEntities();
    const entity = all.find((row) => row.aliases.length > 0)!;
    await api.guideEdit(entity.id, { aliases: [...entity.aliases.map((alias) => alias.text), 'Second name'].join(';') });
    const offered = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    function Page() {
      const [entities, setEntities] = useState<GuideEntity[]>();
      const reload = useCallback(async () => setEntities(await api.guideEntities()), []);
      useEffect(() => void reload(), [reload]);
      const current = entities?.find((row) => row.id === entity.id);
      return current && <GuideDetail entity={current} entities={entities!} reload={reload} notify={vi.fn()} goToManuscript={vi.fn()} />;
    }
    render(
      <ApiProvider api={api}>
        <Page />
      </ApiProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Edit this entry' }));
    const first = entity.aliases[0]!.text;
    fireEvent.click(screen.getByRole('button', { name: `Remove alias ${first}` }), { detail: 1 });
    await waitFor(() => expect(offered).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole('button', { name: `Remove alias ${first}` })).toBeNull());
    const kept = screen.getByRole('button', { name: 'Remove alias Second name' });
    kept.focus();
    await act(async () => void (await offered.mock.calls[0]![1]()));
    await screen.findByRole('button', { name: `Remove alias ${first}` });
    expect(screen.getByRole('button', { name: 'Remove alias Second name' })).toBe(kept);
    expect(document.activeElement).toBe(kept);
  });
});
