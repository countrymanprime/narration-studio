// @vitest-environment jsdom
// The header's buttons take each other's places, so the second click of a double click does nothing, and each press leaves focus where the
// narrator carries on (#4467).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_ENTITIES } from '../../api/mockFixtures';
import type { GuideEntity } from '../../types';
import { GuideDetail } from './GuideDetail';

afterEach(() => cleanup());

const unlocked = WIRE_ENTITIES.find((row) => !row.locked) as GuideEntity;

/** Where the router is, so a press on Find that should have done nothing is seen. */
function Place() {
  return <output data-testid="place">{useLocation().pathname}</output>;
}
const place = () => screen.getByTestId('place').textContent;

function renderDetail() {
  const api = createMockApi();
  const lock = vi.spyOn(api, 'guideSetLocked');
  render(
    <MemoryRouter>
      <Place />
      <ApiProvider api={api}>
        <GuideDetail entity={unlocked} entities={WIRE_ENTITIES} reload={vi.fn().mockResolvedValue(undefined)} notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>
    </MemoryRouter>,
  );
  return { api, lock };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name), { detail: 1 });
const secondClick = (name: string) => fireEvent.click(button(name), { detail: 2 });

describe('Story Bible header: a double click presses one button once', () => {
  it('Edit, then nothing on the Delete or Discard that took its place', () => {
    renderDetail();
    press('Edit this entry');
    secondClick('Delete entry');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    secondClick('Discard changes');
    expect(button('Save changes to this entry')).toBeTruthy();
  });

  it('a separate click still presses', () => {
    renderDetail();
    press('Edit this entry');
    press('Delete entry');
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('Discard, then nothing on the Lock or Edit that took its place', () => {
    const { lock } = renderDetail();
    press('Edit this entry');
    press('Discard changes');
    secondClick('Lock entry');
    secondClick('Edit this entry');
    expect(lock).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Save changes to this entry' })).toBeNull();
  });

  it('a second click on Save does not save again', () => {
    const { api } = renderDetail();
    const save = vi.spyOn(api, 'guideEdit');
    press('Edit this entry');
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Another name' } });
    secondClick('Save changes to this entry');
    expect(save).not.toHaveBeenCalled();
  });

  it('Save, then nothing on the Find that took its place', async () => {
    renderDetail();
    press('Edit this entry');
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Another name' } });
    press('Save changes to this entry');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes to this entry' })).toBeNull());
    secondClick('Find in the manuscript');
    expect(place()).toBe('/');
    press('Find in the manuscript');
    expect(place()).not.toBe('/');
  });

  it('Lock, then nothing on a second click of the neighbour that moved under the pointer, or of Lock itself', async () => {
    const { lock } = renderDetail();
    press('Lock entry');
    await waitFor(() => expect(button('Lock entry').getAttribute('aria-busy')).not.toBe('true'));
    secondClick('Lock entry');
    secondClick('Find in the manuscript');
    expect(lock).toHaveBeenCalledTimes(1);
    expect(place()).toBe('/');
  });
});

describe('Story Bible header: where focus goes', () => {
  const keyPress = (name: string) => {
    button(name).focus();
    fireEvent.click(button(name));
  };

  it('Edit puts it in the first field, Discard on Edit', async () => {
    renderDetail();
    keyPress('Edit this entry');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' })));
    keyPress('Discard changes');
    await waitFor(() => expect(document.activeElement).toBe(button('Edit this entry')));
  });

  it('Save puts it on Edit', async () => {
    renderDetail();
    keyPress('Edit this entry');
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Another name' } });
    keyPress('Save changes to this entry');
    await waitFor(() => expect(document.activeElement).toBe(button('Edit this entry')));
  });
});

describe('Story Bible header while a save is out, and after Mark reviewed (#4523)', () => {
  it('Discard is off with its reason until the save answers', () => {
    const { api } = renderDetail();
    vi.spyOn(api, 'guideEdit').mockImplementation(() => new Promise<undefined>(() => undefined));
    press('Edit this entry');
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Another name' } });
    press('Save changes to this entry');
    const discard = button('Discard changes');
    expect(discard.getAttribute('aria-disabled')).toBe('true');
    expect(discard.getAttribute('aria-description')).toBe('Saving. Wait for it to finish.');
    fireEvent.click(discard);
    expect(button('Save changes to this entry')).toBeTruthy();
  });

  it('Mark reviewed leaves focus on Edit when it goes', async () => {
    const api = createMockApi();
    const flagged = { ...unlocked, review: { entry: true, aliases: [] } } as GuideEntity;
    const draw = (entity: GuideEntity) => (
      <ApiProvider api={api}>
        <GuideDetail entity={entity} entities={WIRE_ENTITIES} reload={vi.fn().mockResolvedValue(undefined)} notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>
    );
    vi.spyOn(api, 'guideMarkReviewed').mockResolvedValue(undefined as never);
    const view = render(draw(flagged));
    button('Mark reviewed').focus();
    fireEvent.click(button('Mark reviewed'));
    await waitFor(() => expect(api.guideMarkReviewed).toHaveBeenCalled());
    view.rerender(draw(unlocked));
    await waitFor(() => expect(document.activeElement).toBe(button('Edit this entry')));
  });
});
