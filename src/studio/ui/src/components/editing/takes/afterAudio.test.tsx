// @vitest-environment jsdom
// A retake after the last audio (#5114) is listed with the line's takes, to hear and compare, and cannot be kept yet.
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { suggestionFor } from './evidence';
import { measuredPassage } from './takeFixtures';
import { TakeLines } from './TakeLines';
import { choosableTakes, type LinePassage } from './types';

const REASON = 'The app cannot put this retake in place of the old read yet.';

function withRetake(): LinePassage {
  const passage = measuredPassage();
  const first = passage.takes[0]!;
  return {
    ...passage,
    takes: [first, { ...first, id: 'after:f1', label: 'Retake after the last audio', active: false, retake: 'f1', useReason: REASON, evidence: undefined }],
  };
}

describe('a retake after the last audio in the takes list', () => {
  it('is listed last, playable, with Use the new read off and its reason, on a line with one take of its own', () => {
    const onKeep = vi.fn();
    render(<TakeLines passage={withRetake()} onTake={null} keptId={null} playingId={null} gate={{ ok: true }} onKeep={onKeep} onPlay={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Play Retake after the last audio' })).toBeTruthy();
    const keep = screen.getByRole('button', { name: 'Use the new read…' });
    expect(keep.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(keep);
    expect(onKeep).not.toHaveBeenCalled();
    // The one take in the line's place has nothing to be kept over.
    expect(screen.queryByRole('button', { name: `Keep ${withRetake().takes[0]!.label}` })).toBeNull();
    expect(screen.getByText((text) => text.includes(REASON))).toBeTruthy();
  });

  it('is never counted as a take that can be kept or suggested', () => {
    expect(choosableTakes(withRetake().takes)).toHaveLength(1);
    expect(suggestionFor(withRetake().takes).take).not.toBe('after:f1');
  });
});
