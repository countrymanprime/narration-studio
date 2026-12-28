// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mark, MarkType } from '../../../../api/contracts/marks';
import type { GuideEntity } from '../../../../api/contracts/storyBible';
import { scriptContextProvider, type MenuHandlers, type ReaderSelection, type ScriptMenuDeps } from './contextProvider';

const types: MarkType[] = [
  { key: 'tone', name: 'Tone', colour: 'copper', style: 'underline', asks: false },
  { key: 'query', name: 'Query', colour: 'bad', style: 'underline', asks: true },
];
const mark = (id: string, type: string, status?: 'open' | 'resolved'): Mark =>
  ({
    id,
    chapterId: 'c1',
    paragraphId: 'p1',
    paragraph: 0,
    start: 0,
    end: 3,
    quote: 'Hi',
    type,
    text: 'n',
    status,
    thread: [],
    createdAt: '',
    stale: false,
  }) as Mark;
const entry = { id: 'e1', canonical_name: 'Alice', category: 'Character', aliases: [] } as unknown as GuideEntity;
const selection: ReaderSelection = { chapterId: 'c1', paragraphId: 'p1', start: 0, end: 6, quote: 'Hatter' };
const onEntry: ReaderSelection = { ...selection, end: 5, quote: 'Alice' };
type Row = { key: string; label: string; unavailable?: string; submenu?: Row[]; onSelect: () => void };
/** The labels as the menu reaches them: a submenu's row then the item's own name. */
const named = (items: Row[]) => items.flatMap((i) => (i.submenu ? i.submenu.map((c) => `${i.label}: ${c.label}`) : [i.label]));
/** Every row, a submenu's included. */
const rows = (items: Row[]): Row[] => items.flatMap((i) => [i, ...rows(i.submenu ?? [])]);

afterEach(() => void (document.body.innerHTML = ''));

function build(handlers: Partial<MenuHandlers> = {}, marks: Mark[] = [], entries: GuideEntity[] = [entry]) {
  const commands = {
    setMarkType: vi.fn(async () => null),
    removeMark: vi.fn(async () => null),
    setStatus: vi.fn(async () => null),
    createEntryFrom: vi.fn(async () => null),
    setPrep: vi.fn(async () => null),
  };
  const all: MenuHandlers = {
    selectionAt: () => null,
    openFind: vi.fn(),
    showMark: vi.fn(),
    showWord: vi.fn(),
    showEntry: vi.fn(),
    lookUp: vi.fn(),
    copy: vi.fn(),
    goToChapter: vi.fn(),
    composeMark: vi.fn(),
    ...handlers,
  };
  const deps: ScriptMenuDeps = {
    lists: () => ({ types, marks, entries, kinds: ['Character', 'Place'], chapters: [{ id: 'c1', title: 'One' }], prepOf: () => 'progress' }),
    commands,
    handlers: () => all,
  };
  return { provider: scriptContextProvider(deps), commands, handlers: all };
}

function dom(html: string): Element {
  document.body.innerHTML = html;
  return document.body.querySelector('[data-t]')!;
}

describe('context-provider-matches-the-targets', () => {
  it('answers for the Script’s targets and for nothing else', () => {
    const { provider } = build();
    expect(provider.match(dom('<p data-pid="p1"><span data-t>x</span></p>'))).toBe(true);
    expect(provider.match(dom('<div data-jump="c1"><b data-t>x</b></div>'))).toBe(true);
    expect(provider.match(dom('<table><tr data-w="caius"><td data-t>x</td></tr></table>'))).toBe(true);
    expect(provider.match(dom('<div data-t>elsewhere</div>'))).toBe(false);
    expect(provider.match(dom('<div data-bm="b1"><i data-t>ribbon</i></div>'))).toBe(false);
  });

  it('a selection gets the mock’s items with the types and kinds from the lists', () => {
    const { provider } = build({ selectionAt: () => selection });
    const labels = named(provider.items(dom('<p data-pid="p1"><span data-t>Hatter</span></p>')));
    expect(labels).toEqual([
      'Mark as: Tone',
      'Mark as: Query',
      'Mark as: Pronunciation (a word)',
      'Add to the Story Bible as: Character',
      'Add to the Story Bible as: Place',
      'Look up “Hatter”',
      'Find “Hatter” in the manuscript',
      'Copy',
    ]);
  });

  it('puts the Mark as, Story Bible and My prep choices in a submenu each, so the menu is a handful of rows (alignment audit XSC-19)', () => {
    const { provider } = build({ selectionAt: () => selection });
    const top = provider.items(dom('<p data-pid="p1"><span data-t>Hatter</span></p>'));
    expect(top.map((i) => i.label)).toEqual(['Mark as', 'Add to the Story Bible as', 'Look up “Hatter”', 'Find “Hatter” in the manuscript', 'Copy']);
    expect(top.filter((i) => i.submenu).map((i) => i.submenu!.length)).toEqual([3, 2]);
    const chapter = build({ recordChapter: vi.fn() }).provider.items(dom('<div data-jump="c1"><b data-t>One</b></div>'));
    expect(chapter.map((i) => i.label)).toEqual(['Go to this chapter', 'Record in Booth', 'My prep']);
    const marked = build({}, [mark('m1', 'query', 'open')]).provider.items(dom('<p data-pid="p1"><mark data-a="m1" data-st="highlight" data-t>Hi</mark></p>'));
    expect(marked.map((i) => i.label)).toEqual(['Open the thread', 'Mark resolved', 'Change type', 'Delete mark']);
  });

  it('leaves out Add to the Story Bible as when it would have nothing in it', () => {
    const { provider } = build({ selectionAt: () => onEntry });
    expect(provider.items(dom('<p data-pid="p1"><span data-t>Alice</span></p>')).map((i) => i.key)).not.toContain('bible-as');
  });

  it('does not offer to add a name the Story Bible already has, by its name or one of its aliases', () => {
    const own = build({ selectionAt: () => onEntry });
    expect(rows(own.provider.items(dom('<p data-pid="p1"><span data-t>Alice</span></p>'))).map((i) => i.key)).not.toContain('bible-as-Place');
    const aliased = build({ selectionAt: () => ({ ...selection, quote: ' ali ' }) }, [], [{ ...entry, aliases: [{ text: 'Ali' }] } as unknown as GuideEntity]);
    expect(rows(aliased.provider.items(dom('<p data-pid="p1"><span data-t>Ali</span></p>'))).map((i) => i.key)).not.toContain('bible-as-Place');
  });

  it('a mark gets its thread, status, type and delete items; a note has no status item', () => {
    const asked = build({}, [mark('m1', 'query', 'open')]);
    const items = asked.provider.items(dom('<p data-pid="p1"><mark data-a="m1" data-st="highlight" data-t>Hi</mark></p>'));
    expect(named(items)).toEqual(['Open the thread', 'Mark resolved', 'Change type: Tone', 'Change type: Query', 'Delete mark']);
    expect(rows(items).find((i) => i.key === 'mark-type-query')?.unavailable).toBeTruthy();
    const note = build({}, [mark('m1', 'tone')]);
    expect(named(note.provider.items(dom('<p data-pid="p1"><mark data-a="m1" data-st="highlight" data-t>Hi</mark></p>')))).toEqual([
      'Edit the note',
      'Change type: Tone',
      'Change type: Query',
      'Delete mark',
    ]);
  });

  it('a resolved query offers Reopen', () => {
    const { provider } = build({}, [mark('m1', 'query', 'resolved')]);
    expect(provider.items(dom('<p data-pid="p1"><mark data-a="m1" data-st="highlight" data-t>Hi</mark></p>'))[1].label).toBe('Reopen');
  });

  it('a name gets Open in the side panel and Find; the first matching target wins over the selection', () => {
    const { provider } = build({ selectionAt: () => onEntry });
    const items = provider.items(dom('<p data-pid="p1"><span data-ent="e1" data-t>Alice</span></p>'));
    expect(items.slice(0, 2).map((i) => i.label)).toEqual(['Open “Alice” in the side panel', 'Find “Alice” in the manuscript']);
    expect(items.length).toBeGreaterThan(2);
    // The name's own Find is the only one: the selection of the same words does not offer a second.
    expect(items.filter((i) => i.label.startsWith('Find'))).toHaveLength(1);
  });

  it('a quoted phrase gets the speaker item first, which opens the picker on its cue', () => {
    const pickSpeaker = vi.fn();
    const { provider } = build({ pickSpeaker });
    const html = (spk: string, state: string) => `<p data-pid="p1"><span data-ph="q1" data-spk="${spk}" data-state="${state}"><b data-t>Hi</b></span></p>`;
    expect(provider.items(dom(html(entry.id, 'suggested')))[0]!.label).toBe(`Speaker: ${entry.canonical_name} (suggested)…`);
    expect(provider.items(dom(html(entry.id, 'confirmed')))[0]!.label).toBe(`Speaker: ${entry.canonical_name}…`);
    expect(provider.items(dom(html('', 'narration')))[0]!.label).toBe('Speaker: Narration…');
    const items = provider.items(dom(html('', 'unknown')));
    expect(items[0]!.label).toBe('Speaker: not set…');
    items[0]!.onSelect();
    expect(pickSpeaker).toHaveBeenCalledWith('q1', expect.anything(), null);
    expect(
      build()
        .provider.items(dom(html('', 'unknown')))
        .map((i) => i.label),
    ).not.toContain('Speaker: not set…');
  });

  it('a chapter row or boundary card gets Go to, Record in Booth, and the prep states', () => {
    const { provider } = build({ recordChapter: vi.fn() });
    const items = provider.items(dom('<div data-jump="c1"><b data-t>One</b></div>'));
    expect(named(items)).toEqual(['Go to this chapter', 'Record in Booth', 'My prep: Not started', 'My prep: In progress', 'My prep: Prepped']);
    expect(rows(items).find((i) => i.key === 'prep-progress')?.unavailable).toBeTruthy();
    expect(named(provider.items(dom('<section data-bound="" data-ch="c1"><b data-t>One</b></section>')))).toHaveLength(5);
  });

  it('a word of the side panel gets Show only: it is a Story Bible entry, removed there with the entry (#2595)', () => {
    const { provider, handlers } = build();
    const items = provider.items(dom('<table><tr data-w="caius"><td data-t>x</td></tr></table>'));
    expect(items.map((i) => i.label)).toEqual(['Show “caius”']);
    items[0].onSelect();
    expect(handlers.showWord).toHaveBeenCalledWith('caius');
  });
});

describe('menu-items-run-the-hooks-commands', () => {
  it('each item calls a command or a handler with the target’s ids', async () => {
    const mine = build({ selectionAt: () => selection }, [mark('m1', 'query', 'open')]);
    const items = mine.provider.items(dom('<p data-pid="p1"><mark data-a="m1" data-st="highlight" data-t>Hi</mark></p>'));
    const run = (key: string) =>
      rows(items)
        .find((i) => i.key === key)!
        .onSelect();
    run('mark-open');
    run('mark-status');
    run('mark-type-tone');
    run('mark-delete');
    run('mark-as-tone');
    run('mark-as-word');
    run('bible-as-Place');
    run('look-up');
    run('find');
    run('copy');
    expect(mine.handlers.showMark).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }));
    expect(mine.commands.setStatus).toHaveBeenCalledWith('m1', 'resolved');
    expect(mine.commands.setMarkType).toHaveBeenCalledWith('m1', 'tone');
    expect(mine.commands.removeMark).toHaveBeenCalledWith('m1');
    expect(mine.handlers.composeMark).toHaveBeenCalledWith('tone', selection);
    // How the words are said opens their card on the Words tab; nothing is created (#2595).
    expect(mine.handlers.showWord).toHaveBeenCalledWith('Hatter');
    expect(mine.commands.createEntryFrom).toHaveBeenCalledWith('Place', 'Hatter');
    expect(mine.handlers.lookUp).toHaveBeenCalledWith('Hatter', selection);
    expect(mine.handlers.openFind).toHaveBeenCalledWith('Hatter');
    expect(mine.handlers.copy).toHaveBeenCalledWith('Hatter');
  });

  it('Bookmark here and Record from here run the page’s handlers', () => {
    const bookmarkHere = vi.fn();
    const recordFromHere = vi.fn();
    const { provider } = build({ selectionAt: () => selection, bookmarkHere, recordFromHere });
    const items = provider.items(dom('<p data-pid="p1"><span data-t>Alice</span></p>'));
    items.find((i) => i.key === 'bookmark-here')!.onSelect();
    items.find((i) => i.key === 'record-from-here')!.onSelect();
    expect(bookmarkHere).toHaveBeenCalledWith(selection);
    expect(recordFromHere).toHaveBeenCalledWith(selection);
  });
});

describe('no-dead-menu-items', () => {
  it('leaves out Record from here, Bookmark here and Record in Booth when the page gave no handler', () => {
    const { provider } = build({ selectionAt: () => selection });
    const labels = provider.items(dom('<p data-pid="p1"><span data-t>Alice</span></p>')).map((i) => i.label);
    expect(labels).not.toContain('Record from here');
    expect(labels).not.toContain('Bookmark here');
    expect(provider.items(dom('<div data-jump="c1"><b data-t>One</b></div>')).map((i) => i.label)).not.toContain('Record in Booth');
  });

  it('no item is disabled unless the mock shows it so', () => {
    const { provider } = build({ selectionAt: () => selection });
    expect(provider.items(dom('<p data-pid="p1"><span data-t>Alice</span></p>')).filter((i) => i.unavailable)).toEqual([]);
  });
});
