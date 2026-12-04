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
  it("lists this chapter's characters first under In this chapter, then the rest under Everyone else, and never the narrator", () => {
    show();
    expect(names().map((text) => text.replace(/^Confirm.*/, 'confirm'))).toEqual(['confirm', 'Hatter', 'Alice', 'White Rabbit', 'Caterpillar']);
    expect(screen.getByText('In this chapter')).toBeTruthy();
    expect(screen.getByText('Everyone else')).toBeTruthy();
    expect(screen.queryByText(/narrator/i)).toBeNull();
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
    expect(names()).toEqual(['Alice', 'Hatter']);
    expect(screen.queryByText('Everyone else')).toBeNull();
  });
});

describe('SpeakerPickList pick keys, per page', () => {
  it('on a page where Enter picks (the Script page) it names no pick key', () => {
    show();
    expect(screen.queryByText(/Picks the highlighted one/)).toBeNull();
    expect(screen.getByRole('combobox').hasAttribute('aria-describedby')).toBe(false);
  });

  it("on a page where Enter is the take key (the Booth) it names Shift+Enter, on screen and as the box's description", () => {
    show({ pickKeys: ['Shift', 'Enter'] });
    expect(screen.getByText(/Picks the highlighted one; Enter starts a take/)).toBeTruthy();
    const described = screen.getByRole('combobox').getAttribute('aria-describedby');
    expect(document.getElementById(described ?? 'none')?.textContent).toContain('Picks the highlighted one');
  });
});
