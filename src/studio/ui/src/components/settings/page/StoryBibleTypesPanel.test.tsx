// @vitest-environment jsdom
import { findToast, toastTexts, fakeClock, failTwiceMore } from '../../../fixtures/toasts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { overlay } from '../../../overlay/overlayService';
import type { NarrationApi } from '../../../types';
import { kindSwatch } from '../../storybible/entryList';
import { expectHolderCleanAfterSave } from '../../../studio/drafts/holderContract';
import { UnsavedDraftsProvider, useUnsavedDrafts } from '../../../studio/drafts/unsavedDrafts';
import { StoryBibleTypesPanel } from './StoryBibleTypesPanel';

afterEach(cleanup);

// The mock host's Story Bible has the default types, six Character entries and one Place entry.
async function renderPanel(api: NarrationApi = createMockApi()) {
  render(
    <ApiProvider api={api}>
      <StoryBibleTypesPanel />
    </ApiProvider>,
  );
  await screen.findByRole('textbox', { name: 'Type name: Character' });
  return api;
}

const panel = () => screen.getByRole('region', { name: 'Story Bible types' });
const nameField = (type: string) => within(panel()).getByRole('textbox', { name: `Type name: ${type}` }) as HTMLInputElement;
const removeButton = (type: string) => within(panel()).getByRole('button', { name: `Remove ${type}` });

afterEach(() => void vi.useRealTimers());

describe('Story Bible types panel (SN-M53)', () => {
  it('a type colour edit recolours the list', async () => {
    const api = await renderPanel();
    const setColour = vi.spyOn(api, 'guideTypeSetColour');
    await userEvent.click(within(panel()).getByRole('button', { name: 'Colour for Place: Blue' }));
    expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('aria-label'))).toEqual(['Green', 'Blue', 'Violet', 'Amber', 'Teal', 'Rose']);
    await userEvent.click(screen.getByRole('radio', { name: 'Rose' }));
    await waitFor(() => expect(setColour).toHaveBeenCalledWith('Place', 'rose'));
    await waitFor(() => expect(within(panel()).getByRole('button', { name: 'Colour for Place: Rose' })).toBeTruthy());
    expect(screen.queryByRole('combobox', { name: /Colour for/ })).toBeNull();
    // The Story Bible list reads the same list back, so its Place rows and chip are drawn in the new colour.
    expect(kindSwatch(await api.guideTypes(), 'Place')).toBe('event');
  });

  // An arrow key in the open swatches saves each step. The second key arrives while the first save is out: it is not sent, so the host
  // never gets two colour calls whose answers could cross, and focus stays on the swatch the narrator reached.
  it('arrow keys save one colour at a time and keep focus while the host answers', async () => {
    const api = createMockApi();
    const answers: (() => void)[] = [];
    const real = api.guideTypeSetColour.bind(api);
    const setColour = vi.spyOn(api, 'guideTypeSetColour').mockImplementation(async (name, colour) => {
      await new Promise<void>((resolve) => answers.push(resolve));
      return real(name, colour);
    });
    await renderPanel(api);
    await userEvent.click(within(panel()).getByRole('button', { name: 'Colour for Place: Blue' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Blue' })));

    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
    expect(setColour.mock.calls).toEqual([['Place', 'violet']]);
    expect(screen.getByRole('radiogroup').getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Violet' }));

    await act(async () => answers[0]!());
    await waitFor(() => expect(screen.getByRole('radiogroup').getAttribute('aria-busy')).toBeNull());
    expect(screen.getByRole('radio', { name: 'Violet' }).getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Violet' }));
    expect((await api.guideTypes()).find((type) => type.name === 'Place')?.colour).toBe('violet');

    await userEvent.keyboard('{ArrowRight}');
    expect(setColour.mock.calls).toEqual([
      ['Place', 'violet'],
      ['Place', 'amber'],
    ]);
    await act(async () => answers[1]!());
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Amber' }).getAttribute('aria-checked')).toBe('true'));
  });

  it('has a per-type Can speak checkbox wired to the data', async () => {
    const api = await renderPanel();
    const setSpeaks = vi.spyOn(api, 'guideTypeSetSpeaks');
    const character = within(panel()).getByRole('checkbox', { name: 'Can speak: Character' });
    const place = within(panel()).getByRole('checkbox', { name: 'Can speak: Place' });
    expect(character.getAttribute('aria-checked')).toBe('true');
    expect(place.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(place);
    await waitFor(() => expect(setSpeaks).toHaveBeenCalledWith('Place', true));
    await waitFor(() => expect(within(panel()).getByRole('checkbox', { name: 'Can speak: Place' }).getAttribute('aria-checked')).toBe('true'));
    expect((await api.guideTypes()).find((type) => type.name === 'Place')?.speaks).toBe(true);
  });

  it('rename moves the entries and refuses an empty or taken name', async () => {
    const api = await renderPanel();
    const rename = vi.spyOn(api, 'guideTypeRename');
    const placesBefore = (await api.guideEntities()).filter((entry) => entry.category === 'Place').length;

    fireEvent.change(nameField('Place'), { target: { value: 'Location' } });
    fireEvent.keyDown(nameField('Place'), { key: 'Enter' });
    await waitFor(() => expect(rename).toHaveBeenCalledWith('Place', 'Location'));
    await screen.findByRole('textbox', { name: 'Type name: Location' });
    const entries = await api.guideEntities();
    expect(entries.filter((entry) => entry.category === 'Location')).toHaveLength(placesBefore);
    expect(entries.some((entry) => entry.category === 'Place')).toBe(false);
    expect(within(panel()).getByText(`${placesBefore} ${placesBefore === 1 ? 'entry' : 'entries'}`, { selector: '[data-type-count="Location"]' })).toBeTruthy();

    // An empty name never reaches the host and the field goes back to the type's name.
    rename.mockClear();
    fireEvent.change(nameField('Location'), { target: { value: '   ' } });
    fireEvent.blur(nameField('Location'));
    expect(rename).not.toHaveBeenCalled();
    expect(nameField('Location').value).toBe('Location');

    // A taken name is refused by the host: its sentence shows and the field goes back.
    fireEvent.change(nameField('Location'), { target: { value: 'Character' } });
    fireEvent.blur(nameField('Location'));
    await findToast('already');
    expect(nameField('Location').value).toBe('Location');
    expect((await api.guideTypes()).map((type) => type.name)).toContain('Location');
  });

  it('a new type named with only invisible characters is refused like an empty one and adds nothing (#3382 f)', async () => {
    const api = await renderPanel();
    const add = vi.spyOn(api, 'guideTypeAdd');
    const box = within(panel()).getByRole('textbox', { name: 'New type' });
    fireEvent.change(box, { target: { value: String.fromCodePoint(0x200b, 0x200d) } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(add).not.toHaveBeenCalled();
  });

  it('remove is disabled while a type is in use or is the last one; adding needs a new name', async () => {
    const api = await renderPanel();
    const remove = vi.spyOn(api, 'guideTypeRemove');
    const add = vi.spyOn(api, 'guideTypeAdd');

    // In use: Character has entries.
    await waitFor(() => expect(within(panel()).getByText('6 entries', { selector: '[data-type-count="Character"]' })).toBeTruthy());
    expect(removeButton('Character').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(removeButton('Character'));
    expect(remove).not.toHaveBeenCalled();

    // Not in use: Lore goes.
    expect(removeButton('Lore').getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(removeButton('Lore'));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('Lore'));
    await waitFor(() => expect(within(panel()).queryByRole('textbox', { name: 'Type name: Lore' })).toBeNull());

    // Adding needs a new name: an empty or taken one is refused and the field keeps what was typed.
    const newType = within(panel()).getByRole('textbox', { name: 'New type' }) as HTMLInputElement;
    const addButton = within(panel()).getByRole('button', { name: 'Add type' });
    await waitFor(() => expect(addButton.getAttribute('aria-disabled')).toBeNull(), { timeout: 3000 });
    fireEvent.click(addButton);
    expect(add).not.toHaveBeenCalled();
    await findToast('Give the type a new name.');
    fireEvent.change(newType, { target: { value: 'character' } });
    fireEvent.click(addButton);
    await waitFor(() => expect(add).toHaveBeenCalledWith('character'));
    await findToast('already');
    expect(newType.value).toBe('character');

    fireEvent.change(newType, { target: { value: 'Creature' } });
    fireEvent.keyDown(newType, { key: 'Enter' });
    await screen.findByRole('textbox', { name: 'Type name: Creature' });
    expect(newType.value).toBe('');
    // The refusals are gone; the removal's message, with its Undo, stands.
    await waitFor(() => expect(toastTexts()).toEqual(['Removed the type “Lore”.']));
  });

  it('Undo on the removal’s message puts the type back where it stood', async () => {
    const api = await renderPanel();
    const restore = vi.spyOn(api, 'guideTypeRestore');
    const names = () =>
      within(panel())
        .getAllByRole('textbox', { name: /^Type name: / })
        .map((box) => (box as HTMLInputElement).value);
    await waitFor(() => expect(removeButton('Lore').getAttribute('aria-disabled')).toBeNull());
    const before = names();
    const undo = vi.spyOn(overlay, 'toastUndo');
    fireEvent.click(removeButton('Lore'));
    await waitFor(() => expect(undo).toHaveBeenCalled());
    expect(names()).not.toContain('Lore');
    await act(() => undo.mock.calls[0]![1]());
    expect(restore).toHaveBeenCalledWith('Lore');
    await waitFor(() => expect(names()).toEqual(before));
  });

  it('Enter in an empty New type does nothing', async () => {
    const api = await renderPanel();
    const add = vi.spyOn(api, 'guideTypeAdd');
    fireEvent.keyDown(within(panel()).getByRole('textbox', { name: 'New type' }), { key: 'Enter' });
    expect(add).not.toHaveBeenCalled();
    expect(toastTexts()).toEqual([]);
  });

  it('names the Can speak box with no space before the colon', async () => {
    await renderPanel();
    expect(within(panel()).getByRole('checkbox', { name: 'Can speak: Place' })).toBeTruthy();
  });

  it('a second press on Remove before the host answers removes nothing more (the next row moves under the pointer)', async () => {
    const api = await renderPanel();
    const real = api.guideTypeRemove.bind(api);
    let finish: () => void = () => {};
    const remove = vi.spyOn(api, 'guideTypeRemove').mockImplementation(
      (name) =>
        new Promise<void>((resolve) => {
          finish = () => void real(name).then(resolve);
        }),
    );
    fireEvent.click(removeButton('Lore'));
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
    fireEvent.click(removeButton('Organization'));
    expect(remove).toHaveBeenCalledTimes(1);
    await act(async () => undefined); // the queued rename starts a microtask later
    await act(async () => finish());
    await waitFor(() => expect(within(panel()).queryByRole('textbox', { name: 'Type name: Lore' })).toBeNull());
    expect(within(panel()).getByRole('textbox', { name: 'Type name: Organization' })).toBeTruthy();
  });

  // The qa-breaker's B-N1 on #3902: the first removal had been answered, the next row had moved up, and a second press of the same spot removed it too.
  it('a second press on the spot of a removal just after the host answered removes nothing more', async () => {
    const api = await renderPanel();
    const remove = vi.spyOn(api, 'guideTypeRemove');
    fireEvent.click(removeButton('Lore'));
    await waitFor(() => expect(within(panel()).queryByRole('textbox', { name: 'Type name: Lore' })).toBeNull());
    fireEvent.click(removeButton('Item'));
    await act(async () => undefined);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(within(panel()).getByRole('textbox', { name: 'Type name: Item' })).toBeTruthy();
  });

  // B-N4: the press on Remove took the focus out of another type's name box, the rename started, and the removal was dropped without a word.
  it('Remove pressed while another type is being renamed removes the type once the rename is done', async () => {
    const api = await renderPanel();
    const real = api.guideTypeRename.bind(api);
    let finish: () => void = () => {};
    vi.spyOn(api, 'guideTypeRename').mockImplementation(
      (name, to) =>
        new Promise<void>((resolve) => {
          finish = () => void real(name, to).then(resolve);
        }),
    );
    const remove = vi.spyOn(api, 'guideTypeRemove');
    fireEvent.change(nameField('Lore'), { target: { value: 'Lore renamed' } });
    fireEvent.blur(nameField('Lore'));
    fireEvent.click(removeButton('Item'));
    expect(remove).not.toHaveBeenCalled();
    await act(async () => undefined); // the queued rename starts a microtask later
    await act(async () => finish());
    await waitFor(() => expect(remove).toHaveBeenCalledWith('Item'));
    await waitFor(() => expect(within(panel()).queryByRole('textbox', { name: 'Type name: Item' })).toBeNull());
  });

  // B-N3: a right-to-left name in a cut box showed its last words and hid its first.
  it("a type's name box takes the name's own direction", async () => {
    await renderPanel();
    expect(nameField('Character').getAttribute('dir')).toBe('auto');
  });

  // #4468: nothing is drawn differently after a removal and a separate click always removes; the second click of a double click is
  // `useRowRemoval`'s to ignore (useRowRemoval.test.tsx).
  it('right after a removal the other Remove buttons are live, and a separate click removes', async () => {
    const api = await renderPanel();
    fireEvent.click(removeButton('Lore'), { detail: 1 });
    await waitFor(() => expect(within(panel()).queryByRole('textbox', { name: 'Type name: Lore' })).toBeNull());
    await waitFor(() => expect(removeButton('Item').getAttribute('aria-disabled')).toBeNull());
    const remove = vi.spyOn(api, 'guideTypeRemove');
    fireEvent.click(removeButton('Item'), { detail: 1 });
    await waitFor(() => expect(remove).toHaveBeenCalledWith('Item'));
  });

  it('Can speak pressed while another type is being renamed is applied once the rename is done, not dropped', async () => {
    const api = await renderPanel();
    const real = api.guideTypeRename.bind(api);
    let finish: () => void = () => {};
    vi.spyOn(api, 'guideTypeRename').mockImplementation(
      (name, to) =>
        new Promise<void>((resolve) => {
          finish = () => void real(name, to).then(resolve);
        }),
    );
    const speaks = vi.spyOn(api, 'guideTypeSetSpeaks');
    fireEvent.change(nameField('Lore'), { target: { value: 'Lore renamed' } });
    fireEvent.blur(nameField('Lore'));
    fireEvent.click(within(panel()).getAllByRole('checkbox', { name: /Can speak/ })[3]!);
    expect(speaks).not.toHaveBeenCalled();
    await act(async () => undefined); // the queued rename starts a microtask later
    await act(async () => finish());
    await waitFor(() => expect(speaks).toHaveBeenCalledTimes(1));
  });

  // The ux-reviewer's third pass on #3674: a second press during one rename was dropped with nothing shown. Now the first waiting press draws the
  // controls busy, so the second is answered (disabled), and the waiting press itself still runs after the rename.
  it('a press made during a rename waits and the other controls are drawn busy meanwhile, then live again', async () => {
    const api = await renderPanel();
    const real = api.guideTypeRename.bind(api);
    let finish: () => void = () => {};
    vi.spyOn(api, 'guideTypeRename').mockImplementation(
      (name, to) =>
        new Promise<void>((resolve) => {
          finish = () => void real(name, to).then(resolve);
        }),
    );
    const speaks = vi.spyOn(api, 'guideTypeSetSpeaks');
    fireEvent.change(nameField('Lore'), { target: { value: 'Lore renamed' } });
    fireEvent.blur(nameField('Lore'));
    fireEvent.click(within(panel()).getAllByRole('checkbox', { name: /Can speak/ })[3]!);
    await waitFor(() => expect(within(panel()).getByRole('button', { name: 'Add type' }).getAttribute('aria-disabled')).toBe('true'));
    await act(async () => undefined); // the queued rename starts a microtask later
    await act(async () => finish());
    await waitFor(() => expect(speaks).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(within(panel()).getByRole('button', { name: 'Add type' }).getAttribute('aria-disabled')).toBeNull());
  });

  // The ux-reviewer's fifth pass on #3674: while a change was out the colour box looked live and its swatches opened, then a pick was dropped.
  it('the colour box is disabled while a change is out, so no swatch can be picked and dropped', async () => {
    const api = await renderPanel();
    let finish: () => void = () => {};
    vi.spyOn(api, 'guideTypeSetSpeaks').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(within(panel()).getAllByRole('checkbox', { name: /Can speak/ })[3]!);
    await act(async () => undefined);
    const box = within(panel()).getByRole('button', { name: /^Colour for Place/ });
    expect((box as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish());
    await waitFor(() => expect((within(panel()).getByRole('button', { name: /^Colour for Place/ }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('remove is disabled on the last type', async () => {
    const api = createMockApi();
    api.guideTypes = async () => [{ name: 'Character', colour: 'green', speaks: true }];
    api.guideEntities = async () => [];
    await renderPanel(api);
    expect(removeButton('Character').getAttribute('aria-disabled')).toBe('true');
  });

  it('shows the host sentence when the types cannot be read', async () => {
    fakeClock();
    const api = createMockApi();
    api.guideTypes = async () => {
      throw new Error('no project is open');
    };
    render(
      <ApiProvider api={api}>
        <StoryBibleTypesPanel />
      </ApiProvider>,
    );
    await screen.findByRole('button', { name: 'Retry' });
    await failTwiceMore();
    expect((await findToast('no project is open')).action).toBeUndefined();
    expect(within(panel()).queryByRole('alert')).toBeNull();
  });

  it('keeps a Retry in the panel after the toast has gone, and takes the toast away with the panel', async () => {
    fakeClock();
    const api = createMockApi();
    const real = api.guideTypes.bind(api);
    let failing = true;
    api.guideTypes = async () => {
      if (failing) throw new Error('no project is open');
      return real();
    };
    const view = render(
      <ApiProvider api={api}>
        <StoryBibleTypesPanel />
      </ApiProvider>,
    );
    await screen.findByRole('button', { name: 'Retry' });
    await failTwiceMore();
    await findToast('no project is open');
    view.unmount();
    expect(toastTexts()).toEqual([]);
    failing = false;
  });
});

let registry: ReturnType<typeof useUnsavedDrafts>;
function RegistryProbe() {
  registry = useUnsavedDrafts();
  return null;
}

// holder: settings/page/StoryBibleTypesPanel.tsx
// C4 (#3680): a type's row was keyed by its name, so a rename redrew it. The press that left the name box (and so sent the rename) landed on
// a colour box that was then replaced: its swatches never opened, or closed when the rename answered.
describe('a type row outlives its rename', () => {
  async function renameThenPress(api: NarrationApi) {
    await renderPanel(api);
    const name = nameField('Place');
    await userEvent.clear(name);
    await userEvent.type(name, 'Setting');
    // One press: it takes focus from the name box, which sends the rename, and opens the swatches.
    await userEvent.click(within(panel()).getByRole('button', { name: /^Colour for Place: / }));
    return name;
  }

  it('a rename followed by a press on the colour box opens the swatches and keeps them open', async () => {
    const api = createMockApi();
    const answers: (() => void)[] = [];
    const real = api.guideTypeRename.bind(api);
    vi.spyOn(api, 'guideTypeRename').mockImplementation(async (name, to) => {
      await new Promise<void>((resolve) => answers.push(resolve));
      return real(name, to);
    });
    const name = await renameThenPress(api);
    await waitFor(() => expect(screen.getByRole('radiogroup', { name: 'Colour for Place' })).toBeTruthy());
    await act(async () => answers[0]!());
    await waitFor(() => expect(within(panel()).getByRole('button', { name: 'Colour for Setting: Blue' })).toBeTruthy());
    expect(screen.getByRole('radiogroup', { name: 'Colour for Setting' })).toBeTruthy();
    expect(screen.getByRole('radiogroup').contains(document.activeElement)).toBe(true);
    expect(nameField('Setting')).toBe(name);
  });

  it('on a host that answers at once the swatches open and stay open too', async () => {
    const name = await renameThenPress(createMockApi());
    await waitFor(() => expect(screen.getByRole('radiogroup', { name: 'Colour for Setting' })).toBeTruthy());
    expect(screen.getByRole('radiogroup').contains(document.activeElement)).toBe(true);
    expect(nameField('Setting')).toBe(name);
  });

  it('a refused rename leaves the row, and a type added later under that name is a row of its own', async () => {
    const api = createMockApi();
    await renderPanel(api);
    const place = nameField('Place');
    vi.spyOn(api, 'guideTypeRename').mockRejectedValueOnce(new Error('The host refused the name.'));
    await userEvent.clear(place);
    await userEvent.type(place, 'Setting{Enter}');
    await waitFor(() => expect(nameField('Place').value).toBe('Place'));
    expect(nameField('Place')).toBe(place);
    await userEvent.type(within(panel()).getByRole('textbox', { name: 'New type' }), 'Setting{Enter}');
    await waitFor(() => expect(nameField('Setting')).toBeTruthy());
    expect(nameField('Setting')).not.toBe(place);
    expect(nameField('Place')).toBe(place);
  });

  it('a type renamed to the name another type just gave up keeps its own row', async () => {
    await renderPanel();
    const place = nameField('Place');
    const character = nameField('Character');
    await userEvent.clear(place);
    await userEvent.type(place, 'Setting{Enter}');
    await waitFor(() => expect(nameField('Setting')).toBe(place));
    await userEvent.clear(character);
    await userEvent.type(character, 'Place{Enter}');
    await waitFor(() => expect(nameField('Place')).toBe(character));
    expect(nameField('Setting')).toBe(place);
  });
});

describe('text typed in New type is held until it is added (#3457)', () => {
  const mount = async () => {
    const api = createMockApi();
    render(
      <ApiProvider api={api}>
        <UnsavedDraftsProvider>
          <RegistryProbe />
          <StoryBibleTypesPanel />
        </UnsavedDraftsProvider>
      </ApiProvider>,
    );
    await screen.findByRole('textbox', { name: 'Type name: Character' });
    return api;
  };

  it('names a right-to-left New type text isolated in the held label (#4129)', async () => {
    await mount();
    // An Arabic name, written with escapes so no right-to-left character sits in the source.
    const name = '\u0645\u062E\u0644\u0648\u0642';
    fireEvent.change(within(panel()).getByRole('textbox', { name: 'New type' }), { target: { value: name } });
    expect(registry.heldNow().map((held) => held.label)).toEqual([`the new type \u201C\u2068${name}\u2069\u201D`]);
    act(() => registry.discard());
  });

  it('typed New type text asks before leaving: held, named, and dropped by Discard', async () => {
    await mount();
    expect(registry.heldNow()).toEqual([]);
    fireEvent.change(within(panel()).getByRole('textbox', { name: 'New type' }), { target: { value: 'Creature' } });
    expect(registry.heldNow().map((held) => held.label)).toEqual(['the new type “Creature”']);
    act(() => registry.discard());
    expect((within(panel()).getByRole('textbox', { name: 'New type' }) as HTMLInputElement).value).toBe('');
    expect(registry.heldNow()).toEqual([]);
  });

  it('Save & continue adds the type and the box renders clean (the holder contract)', async () => {
    const api = await mount();
    const add = vi.spyOn(api, 'guideTypeAdd');
    fireEvent.change(within(panel()).getByRole('textbox', { name: 'New type' }), { target: { value: 'Creature' } });
    await expectHolderCleanAfterSave(() => registry.save());
    expect(add).toHaveBeenCalledTimes(1);
    expect(registry.heldNow()).toEqual([]);
  });

  it('marks the New type box for the refused name only (#4634)', async () => {
    const api = await mount();
    vi.spyOn(api, 'guideTypeAdd').mockRejectedValueOnce(new Error('That type is already there.'));
    const box = within(panel()).getByRole('textbox', { name: 'New type' });
    fireEvent.change(box, { target: { value: 'Character' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(box.getAttribute('aria-invalid')).toBe('true'));
    fireEvent.change(box, { target: { value: 'Potion' } });
    expect(box.getAttribute('aria-invalid')).toBeNull();
    act(() => registry.discard());
  });

  it('a name whose add is on its way is not held, and the add is sent once (#3457 B12)', async () => {
    const api = await mount();
    const real = api.guideTypeAdd.bind(api);
    let finish: () => void = () => {};
    const add = vi.spyOn(api, 'guideTypeAdd').mockImplementation(
      (name) =>
        new Promise<void>((resolve) => {
          finish = () => void real(name).then(resolve);
        }),
    );
    const box = within(panel()).getByRole('textbox', { name: 'New type' });
    fireEvent.change(box, { target: { value: 'Creature' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(registry.heldNow()).toEqual([]);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(add).toHaveBeenCalledTimes(1);
    await act(async () => undefined); // the queued rename starts a microtask later
    await act(async () => finish());
    await waitFor(() => expect((within(panel()).getByRole('textbox', { name: 'New type' }) as HTMLInputElement).value).toBe(''));
  });
});

describe('a held Enter in New type (#3495)', () => {
  it('adds nothing and says nothing', async () => {
    const api = createMockApi();
    const add = vi.spyOn(api, 'guideTypeAdd');
    await renderPanel(api);
    const box = within(panel()).getByRole('textbox', { name: 'New type' });
    fireEvent.change(box, { target: { value: 'Creature' } });
    fireEvent.keyDown(box, { key: 'Enter', repeat: true });
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    expect(add).not.toHaveBeenCalled();
  });
});
