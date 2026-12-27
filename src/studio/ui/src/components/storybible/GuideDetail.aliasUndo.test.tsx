// @vitest-environment jsdom
// A removed name comes back with everything it had, by one Undo (#4531).
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { overlay } from '../../overlay/overlayService';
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
    const { api, entity, undo } = await removeFirstName();
    await api.guideDelete(entity.id);
    expect(await undo()).toMatchObject({ ok: false, refusal: { reason: expect.stringContaining('was not put back') } });
    expect(await undo()).toMatchObject({ ok: false, refusal: { code: 'already-undone' } });
  });

  it('keeps the step while another entry has the name', async () => {
    const { api, before, entity, name, undo } = await removeFirstName();
    const other = before.find((row) => row.id !== entity.id)!;
    await api.guideEdit(other.id, { aliases: name });
    const refused = { ok: false, refusal: { code: 'host_refused', reason: `“${name}” was not put back: another entry has that name now.` } };
    expect(await undo()).toMatchObject(refused);
    expect(await undo()).toMatchObject(refused);
  });

  it('keeps the step when the refusal can be put right', async () => {
    const { api, name, undo } = await removeFirstName();
    vi.spyOn(api, 'guideAliasRestore').mockRejectedValue(new Error('This entity is locked. Unlock it before editing.'));
    const refused = { ok: false, refusal: { code: 'host_refused', reason: `“${name}” was not put back: This entity is locked. Unlock it before editing.` } };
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
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('the file is in use'), 'error'));
    expect(offered).not.toHaveBeenCalled();
  });
});
