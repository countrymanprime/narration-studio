import { describe, expect, it } from 'vitest';
import { rankEntries, type Entry } from './jumpMenuModel';

// An Arabic name, written with escapes so no right-to-left character sits in the source.
const NAME = '\u0625\u0631\u064A\u0643';
const isolated = `\u2068${NAME}\u2069`;
const command = (title: string): Entry => ({ id: title, group: 'Undo', groupName: 'Undo', title, source: 'command', run: () => {} }) as Entry;

const rank = (term: string, commands: Entry[]) =>
  rankEntries({ page: [], hits: [], commands, term, pageOnly: false, commandsOnly: false }).map((entry) => entry.title);

describe('the Jump menu matches across the isolates round a narrator name (#4129)', () => {
  const replaced = command(`Undo: Replaced 2 words with ${isolated}'s audio`);
  const reviewed = command(`Undo: Reviewed \u201C${isolated}\u201D`);

  it('finds an Undo row by the name with its apostrophe or its quotes', () => {
    expect(rank(`${NAME}'s`, [replaced, reviewed])).toEqual([replaced.title]);
    expect(rank(`\u201C${NAME}\u201D`, [replaced, reviewed])).toEqual([reviewed.title]);
  });

  it('ignores direction marks in the typed term: a term pasted from a History row or typed with a mark still matches', () => {
    expect(rank(`${isolated}'s`, [replaced, reviewed])).toEqual([replaced.title]);
    expect(rank(`\u200F${NAME}\u200E's`, [replaced, reviewed])).toEqual([replaced.title]);
    expect(rank(`\u202E${NAME}`, [replaced, reviewed]).length).toBe(2);
  });

  it('ranks a title that starts with the term first, isolates ignored', () => {
    const other = command('Go to Undo history');
    expect(rank('undo:', [other, replaced])).toEqual([replaced.title]);
    const lead = command(`${isolated} was recorded`);
    expect(rank(NAME, [other, command(`Take of ${NAME}`), lead])[0]).toBe(lead.title);
  });
});

describe('a page asked for by name comes first in Ctrl+K (#4642)', () => {
  const page = (name: string, order: number) => ({ ...command(`Go to ${name}`), page: { name, order } });
  const pages = ['Script', 'Editing', 'Story Bible', 'Production', 'Proof', 'Master & QC'].map(page);
  const settings = { ...command('Open Settings'), page: { name: 'Settings', order: 99 } };
  const category = command('Settings: Speech to text');
  const hit = (title: string): Entry => ({ ...command(title), id: `hit ${title}`, source: 'hit' });
  const item: Entry = { ...command('Opening credits'), id: 'own', source: 'page', groupName: 'Chapters' };
  const hits = [hit('Chapter 9: The Mock Turtle\u2019s Story'), hit('transcribe and proofread the script'), hit('Alice scolded the qc editor')];
  const list = (term: string, pageOnly = false) =>
    rankEntries({ page: [item], hits, commands: [settings, category, ...pages], term, pageOnly, commandsOnly: false }).map((entry) => entry.title);

  it.each([
    ['script', 'Go to Script'],
    ['edit', 'Go to Editing'],
    ['story', 'Go to Story Bible'],
    ['bible', 'Go to Story Bible'],
    ['qc', 'Go to Master & QC'],
    ['settings', 'Open Settings'],
  ])('%j lists the page first, once', (term, first) => {
    expect(list(term)[0]).toBe(first);
    expect(list(term).filter((title) => title === first)).toHaveLength(1);
  });

  it('lists more than one page in the side navigation\u2019s order', () => {
    expect(list('pro').slice(0, 2)).toEqual(['Go to Production', 'Go to Proof']);
  });

  it('keeps the order for a part of a word, for two letters, and in Ctrl+F', () => {
    expect(list('sc')[0]).toBe('transcribe and proofread the script');
    expect(list('alice')[0]).toBe('Alice scolded the qc editor');
    expect(list('roof')[0]).toBe('transcribe and proofread the script');
    expect(list('edit', true)[0]).toBe('Opening credits');
  });

  it('puts a command typed by its whole name before the text', () => {
    expect(rankEntries({ page: [], hits, commands: [category], term: 'settings: speech to text', pageOnly: false, commandsOnly: false })[0]!.title).toBe(
      category.title,
    );
  });
});
