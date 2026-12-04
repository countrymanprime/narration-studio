// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RecordControl } from './RecordControl';

const control = { recording: false, disabled: false, reason: '', toggle: vi.fn(async () => true) };

describe('RecordControl just after a Stop (#3633)', () => {
  it('looks resting (aria-disabled) while it ignores a press, and not otherwise', () => {
    const { rerender } = render(<RecordControl control={{ ...control, resting: true }} />);
    expect(screen.getByRole('button', { name: 'Record' }).getAttribute('aria-disabled')).toBe('true');
    rerender(<RecordControl control={{ ...control, resting: false }} />);
    expect(screen.getByRole('button', { name: 'Record' }).getAttribute('aria-disabled')).toBeNull();
  });

  it('never rests while a take runs: Stop is always live', () => {
    render(<RecordControl control={{ ...control, recording: true, resting: true }} />);
    expect(screen.getByRole('button', { name: 'Stop' }).getAttribute('aria-disabled')).toBeNull();
  });
});

describe('RecordControl keeps its identity through the rest (#3633)', () => {
  it('stays the same element when resting starts and ends, so a keyboard user keeps focus', () => {
    const { rerender } = render(<RecordControl control={{ ...control, resting: false }} />);
    const button = screen.getByRole('button', { name: 'Record' });
    rerender(<RecordControl control={{ ...control, resting: true }} />);
    expect(screen.getByRole('button', { name: 'Record' })).toBe(button);
    rerender(<RecordControl control={{ ...control, resting: false }} />);
    expect(screen.getByRole('button', { name: 'Record' })).toBe(button);
  });
});
