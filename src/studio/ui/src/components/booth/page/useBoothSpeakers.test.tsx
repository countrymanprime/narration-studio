// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { boothUnits, type ReadingParagraph } from '../reading/boothUnits';
import { entities, guideTypes } from '../side/fixture';
import { useBoothSpeakers } from './useBoothSpeakers';

// The owner's answer on #3970: one list of who is in the chapter, read by the voice list, the side panel and the speaker chip's picker.
describe('who is in the chapter, for the speaker chip', () => {
  const paragraphs: ReadingParagraph[] = [{ id: 'p1', text: 'Alice came in. The Queen watched and said nothing.' }];

  it('groups the speaker picker by the same list as the voice list: a character the chapter only names is in it, one it never mentions is not (#3970)', () => {
    const { result } = renderHook(() =>
      useBoothSpeakers({ paragraphs, units: boothUnits(paragraphs), entities, types: guideTypes, correctCue: vi.fn(async () => undefined), toast: vi.fn() }),
    );
    expect([...result.current.inChapter].sort()).toEqual(['Alice', 'Queen']);
    expect(result.current.inThisChapter.map((voice) => voice.name).sort()).toEqual(['Alice', 'Queen']);
  });

  it('keeps a character the chapter never mentions out of the first group, but still offers it as a speaker', () => {
    const away: ReadingParagraph[] = [{ id: 'p1', text: 'Nobody came.' }];
    const { result } = renderHook(() =>
      useBoothSpeakers({ paragraphs: away, units: boothUnits(away), entities, types: guideTypes, correctCue: vi.fn(async () => undefined), toast: vi.fn() }),
    );
    expect(result.current.inChapter.size).toBe(0);
    expect(result.current.characters.map((entity) => entity.canonical_name).sort()).toEqual(['Alice', 'Queen']);
  });
});
