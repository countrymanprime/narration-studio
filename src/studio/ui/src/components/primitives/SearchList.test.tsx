// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchList } from './SearchList';

afterEach(cleanup);

const NAMES = ['Narrator', 'White Rabbit', 'Extras'];

function Harness({ onPick, onKey }: { onPick: (id: string) => void; onKey?: Parameters<typeof SearchList>[0]['onKey'] }) {
  const [query, setQuery] = useState('');
  const options = NAMES.filter((name) => name.toLowerCase().includes(query.toLowerCase())).map((name) => ({ id: name, label: name }));
  return (
    <SearchList
      id="t"
      label="Voices"
      searchLabel="Search voices"
      query={query}
      onQueryChange={setQuery}
      options={options}
      onPick={onPick}
      onKey={onKey}
      empty="No voice matches."
    />
  );
}

describe('SearchList', () => {
  it('the box drives the list: arrows move the highlight and Enter picks it', () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    const box = screen.getByRole('combobox', { name: 'Search voices' });
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box.getAttribute('aria-activedescendant')).toBe('t-option-Extras');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith('Extras');
  });

  it('a new query highlights the first match, and no match says so', () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    const box = screen.getByRole('combobox', { name: 'Search voices' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.change(box, { target: { value: 'rab' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith('White Rabbit');
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByText('No voice matches.')).toBeTruthy();
    // With no list drawn, the box names no list and says it is collapsed (an aria-controls to a missing id is invalid ARIA).
    expect(box.getAttribute('aria-controls')).toBeNull();
    expect(box.getAttribute('aria-expanded')).toBe('false');
    onPick.mockClear();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).not.toHaveBeenCalled();
  });

  it('a key the caller handles is not handled again', () => {
    const onPick = vi.fn();
    const onKey = vi.fn((event: { key: string; ctrlKey: boolean }) => event.key === 'Enter' && event.ctrlKey);
    render(<Harness onPick={onPick} onKey={onKey} />);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search voices' }), { key: 'Enter', ctrlKey: true });
    expect(onKey).toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('a list box of its own lets the list scroll while the search box stays put (#3970)', () => {
    function Capped() {
      return (
        <SearchList
          id="t"
          label="Voices"
          searchLabel="Search voices"
          query=""
          onQueryChange={() => {}}
          options={[{ id: 'a', label: 'A' }]}
          onPick={() => {}}
          listClassName="max-h-40 overflow-auto"
        />
      );
    }
    render(<Capped />);
    const box = screen.getByRole('combobox', { name: 'Search voices' });
    const list = screen.getByRole('listbox', { name: 'Voices' }).closest('[data-search-list-list]');
    expect(list?.className).toContain('overflow-auto');
    // The search box is outside the box that scrolls.
    expect(list?.contains(box)).toBe(false);
  });

  it('a held Enter (a repeat) picks nothing, a fresh one does', () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    const box = screen.getByRole('combobox', { name: 'Search voices' });
    fireEvent.keyDown(box, { key: 'Enter', repeat: true });
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  // qa-breaker, #3970: a pick closes the picker, but it stays on screen a moment, so a second Enter must not pick a second row.
  it('one pick per Enter: a second Enter in a row picks nothing until a key moves the highlight or the query changes', () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    const box = screen.getByRole('combobox', { name: 'Search voices' });
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledTimes(2);
    expect(onPick).toHaveBeenLastCalledWith('White Rabbit');
  });

  it('a query the caller changes highlights the first row again, not the row the filtered list had', () => {
    function Clearing() {
      const [query, setQuery] = useState('e');
      const options = NAMES.filter((name) => name.toLowerCase().includes(query.toLowerCase())).map((name) => ({ id: name, label: name }));
      return (
        <>
          <button type="button" onClick={() => setQuery('')}>
            Clear
          </button>
          <SearchList id="t" label="Voices" searchLabel="Search voices" query={query} onQueryChange={setQuery} options={options} onPick={() => {}} />
        </>
      );
    }
    render(<Clearing />);
    const box = screen.getByRole('combobox', { name: 'Search voices' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box.getAttribute('aria-activedescendant')).toBe('t-option-Extras');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(box.getAttribute('aria-activedescendant')).toBe('t-option-Narrator');
  });
});

describe('SearchList pick keys', () => {
  it("names the key that picks as the box's description, so a screen reader hears it on the box", () => {
    render(
      <SearchList
        id="t"
        label="Voices"
        searchLabel="Search voices"
        query=""
        onQueryChange={() => {}}
        options={[{ id: 'a', label: 'A' }]}
        onPick={() => {}}
        pickKeys={['Shift', 'Enter']}
        empty="None"
      />,
    );
    const box = screen.getByRole('combobox', { name: 'Search voices' });
    expect(box.getAttribute('aria-describedby')).toBe('t-pick-hint');
    expect(document.getElementById('t-pick-hint')?.textContent).toContain('Picks the highlighted one');
  });

  it('with no pick keys the box has no description', () => {
    render(
      <SearchList
        id="t"
        label="Voices"
        searchLabel="Search voices"
        query=""
        onQueryChange={() => {}}
        options={[{ id: 'a', label: 'A' }]}
        onPick={() => {}}
        empty="None"
      />,
    );
    expect(screen.getByRole('combobox', { name: 'Search voices' }).hasAttribute('aria-describedby')).toBe(false);
  });

  it('the scrolling list box is not a Tab stop', () => {
    const { container } = render(
      <SearchList
        id="t"
        label="Voices"
        searchLabel="Search voices"
        query=""
        onQueryChange={() => {}}
        options={[{ id: 'a', label: 'A' }]}
        onPick={() => {}}
        empty="None"
      />,
    );
    expect(container.querySelector('[data-search-list-list]')?.getAttribute('tabindex')).toBe('-1');
  });
});

describe('SearchList Enter does not travel on (SP1)', () => {
  it('the Enter that picks is not seen by a parent, so a page command that presses the focused control does not also run', () => {
    const seen = vi.fn();
    const onPick = vi.fn();
    render(
      <div onKeyDown={(event) => seen(event.key)}>
        <Harness onPick={onPick} />
      </div>,
    );
    const box = screen.getByRole('combobox', { name: 'Search voices' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledWith('ArrowDown');
    expect(seen).not.toHaveBeenCalledWith('Enter');
  });

  it('an Enter with nothing highlighted to pick travels on as any other key', () => {
    const seen = vi.fn();
    render(
      <div onKeyDown={(event) => seen(event.key)}>
        <Harness onPick={vi.fn()} />
      </div>,
    );
    const box = screen.getByRole('combobox', { name: 'Search voices' });
    fireEvent.change(box, { target: { value: 'zzz' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(seen).toHaveBeenCalledWith('Enter');
  });
});
