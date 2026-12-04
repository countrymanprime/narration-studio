import { describe, expect, it } from 'vitest';
import { searchOrder, searchRank } from './nameSearch.selectors';

describe('searchRank', () => {
  it('ranks the exact name or nickname over a prefix, a name that holds it and a nickname that holds it', () => {
    expect(searchRank('queen', 'Queen')).toBe(0);
    expect(searchRank('cat', 'Cheshire Cat', ['Cat'])).toBe(1);
    expect(searchRank('cat', 'Caterpillar')).toBe(2);
    expect(searchRank('cat', 'Cheshire Cat')).toBe(3);
    expect(searchRank('mad', 'Hatter', ['Mad Hatter'])).toBe(4);
    expect(searchRank('zzz', 'Hatter', ['Mad Hatter'])).toBeNull();
  });

  it('finds a name stored decomposed with the same letters typed whole', () => {
    expect(searchRank('zoë', 'Zoë')).toBe(0);
  });
});

describe('searchOrder', () => {
  const names = ['Aardvark', 'Caterpillar', 'Cheshire Cat'];
  const aliases: Record<string, string[]> = { Aardvark: ['Queen of Hearts'], 'Cheshire Cat': ['Cat'] };
  const find = (needle: string, list = names) =>
    searchOrder(
      list,
      needle,
      (name) => name,
      (name) => aliases[name] ?? [],
    );

  it('lists the character whose nickname is exactly what was typed before a longer name that contains it', () => {
    expect(find('cat')).toEqual(['Cheshire Cat', 'Caterpillar']);
    expect(find('Queen of Hearts', ['Aardvark', 'Queen of Hearts'])).toEqual(['Queen of Hearts', 'Aardvark']);
  });

  it('keeps the order it was given for everyone when nothing is typed', () => {
    expect(find('')).toEqual(names);
  });
});
