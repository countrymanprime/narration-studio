// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpeakerPickList } from './SpeakerPickList';

afterEach(cleanup);

const speakers = ['Hatter', 'Alice', 'White Rabbit', 'Caterpillar'];
const inChapter = new Set(['Hatter', 'Alice']);

function show(over: Partial<Parameters<typeof SpeakerPickList>[0]> = {}) {
  const onPick = vi.fn();
  render(<SpeakerPickList id="t" speakers={speakers} inChapter={inChapter} speaker="Hatter" confirmed={false} unknown={false} onPick={onPick} {...over} />);
  return onPick;
}
const names = () => screen.getAllByRole('option').map((row) => row.textContent ?? '');

describe('the speaker list of a phrase (Booth and Script)', () => {
  it("lists this chapter's characters first under In this chapter, then the rest under Everyone else, then Narration and Unknown under No character", () => {
    show();
    expect(names().map((text) => text.replace(/^Confirm.*/, 'confirm'))).toEqual([
      'confirm',
      'Narration',
      'Hatter',
      'Alice',
      'White Rabbit',
      'Caterpillar',
      'Unknown',
    ]);
    expect(screen.getByText('In this chapter')).toBeTruthy();
    expect(screen.getByText('Everyone else')).toBeTruthy();
    expect(screen.getByText('No character')).toBeTruthy();
  });

  it('offers Confirm “X” first for a suggestion, and not while searching, once confirmed or with no speaker', async () => {
    show();
    expect(names()[0]).toContain('Confirm “Hatter”');
    await userEvent.type(screen.getByRole('combobox', { name: 'Search speakers' }), 'a');
    expect(names().some((text) => text.startsWith('Confirm'))).toBe(false);
    cleanup();
    show({ confirmed: true });
    expect(names().some((text) => text.startsWith('Confirm'))).toBe(false);
    cleanup();
    show({ unknown: true, speaker: '' });
    expect(names().some((text) => text.startsWith('Confirm'))).toBe(false);
  });

  it("shows a local model's reason beneath Confirm as plain text", () => {
    show({ reason: 'Suggested by the local model: <b>Hatter</b> spoke last.' });
    const row = screen.getAllByRole('option')[0]!;
    expect(row.textContent).toContain('<b>Hatter</b>');
    expect(within(row).queryByText('Hatter', { selector: 'b' })).toBeNull();
  });

  it('chooses with the mouse and with Enter, and reports the name', async () => {
    const onPick = show();
    await userEvent.click(screen.getByRole('option', { name: /Alice/ }));
    expect(onPick).toHaveBeenCalledWith('Alice');
    cleanup();
    const again = show();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search speakers' }), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search speakers' }), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search speakers' }), { key: 'Enter' });
    expect(again).toHaveBeenCalledWith('Hatter');
  });

  it('finds a character by a nickname without listing the nickname, and marks the confirmed speaker', async () => {
    show({ confirmed: true, speaker: 'White Rabbit', aliases: new Map([['White Rabbit', ['Rabbit', 'Mr Rabbit']]]) });
    // The confirmed speaker is marked wherever it is listed, not only when it is the highlighted first row.
    expect(screen.getByRole('option', { name: /White Rabbit/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('option', { name: /Hatter/ }).getAttribute('aria-selected')).toBe('false');
    await userEvent.type(screen.getByRole('combobox', { name: 'Search speakers' }), 'mr rab');
    expect(names()).toEqual(['White Rabbit']);
  });

  it('a wheel over the list does not reach the page around it (the reading text scrolls on it)', () => {
    const outer = vi.fn();
    render(
      <div onWheel={outer}>
        <SpeakerPickList id="w" speakers={speakers} inChapter={inChapter} speaker="Hatter" confirmed={false} unknown={false} onPick={vi.fn()} />
      </div>,
    );
    fireEvent.wheel(screen.getByRole('listbox'), { deltaY: 100 });
    expect(outer).not.toHaveBeenCalled();
  });

  it('leaves a blank name out and ungrouped when the chapter is not known', () => {
    show({ speakers: ['Alice', '   ', 'Hatter'], inChapter: undefined, confirmed: true });
    expect(names()).toEqual(['Alice', 'Hatter', 'Narration', 'Unknown']);
    expect(screen.queryByText('Everyone else')).toBeNull();
  });

  // #4257: the two that are no character are chosen by id, so a character of the same name stays a row of its own.
  it('lists Narration once at the foot once the line is confirmed, and reports the two apart from characters', async () => {
    const onPick = show({ confirmed: true, speakers: ['Narration', 'Alice'], inChapter: undefined });
    expect(names()).toEqual(['Narration', 'Alice', 'Narration', 'Unknown']);
    await userEvent.click(screen.getAllByRole('option', { name: 'Narration' })[1]!);
    expect(onPick).toHaveBeenLastCalledWith({ none: 'narration' });
    await userEvent.click(screen.getAllByRole('option', { name: 'Narration' })[0]!);
    expect(onPick).toHaveBeenLastCalledWith('Narration');
    await userEvent.click(screen.getByRole('option', { name: 'Unknown' }));
    expect(onPick).toHaveBeenLastCalledWith({ none: 'unknown' });
  });

  it.each([
    ['narr', 'Narration'],
    ['narrator', 'Narration'],
    ['unk', 'Unknown'],
    ['?', 'Unknown'],
  ])('finds %s as %s', async (typed, row) => {
    show();
    await userEvent.type(screen.getByRole('combobox', { name: 'Search speakers' }), typed);
    expect(names()).toEqual([row]);
  });

  it.each([
    [{ confirmed: true, narration: true, speaker: '' }, 'Narration'],
    [{ unknown: true, speaker: '' }, 'Unknown'],
  ])('marks the choice that is set (%o)', (props, row) => {
    show(props);
    expect(screen.getByRole('option', { name: row }).getAttribute('aria-selected')).toBe('true');
    expect(names().some((text) => text.startsWith('Confirm'))).toBe(false);
  });
});
