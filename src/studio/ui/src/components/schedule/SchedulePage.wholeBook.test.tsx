// @vitest-environment jsdom
// The Final delivery row, the verdict pill and "At your pace, done" are one whole-book date (open pickups included).
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PickupItem } from '../../api/contracts/pickups';
import { installKit, mountSchedule } from './scheduleKit.test';

installKit();

// 400 open pickups at 3.6 minutes each are 24 hours of work: days of difference, not a rounding.
const pickup = (n: number): PickupItem => ({
  id: `you:${n}`,
  chapterId: 'c1',
  paragraphId: null,
  paragraph: null,
  time: n,
  at: null,
  type: 'misread',
  script: 'line',
  context: '',
  source: 'you',
  confidence: null,
  confReason: '',
  included: true,
  done: false,
  waiting: false,
});

describe('the Final delivery row and the verdict say one date', () => {
  it('counts the open pickups in the row, the pill and "At your pace, done", so the three dates are the same day', async () => {
    await mountSchedule({
      seed: { deadline: '2026-12-31', milestones: [] },
      statuses: ['not_started', 'not_started'],
      wrap: () => ({ pickupsList: async () => ({ pickups: Array.from({ length: 400 }, (_, i) => pickup(i)), leftOut: [] }) }),
    });
    await screen.findByText(/At your pace, done/);
    const pill = await waitFor(() => {
      const text = document.querySelector('[data-verdict]')?.textContent ?? '';
      expect(text).toMatch(/done [A-Z][a-z]{2} \d+/);
      return text;
    });
    const pillDate = /done ([A-Z][a-z]{2} \d+)/.exec(pill)![1];
    const row = [...document.querySelectorAll('[data-status]')].map((e) => e.getAttribute('aria-label') ?? '').find((l) => /est\. /.test(l)) ?? '';
    expect(row).toContain(`est. ${pillDate}`);
    const paceRow = screen.getByText('At your pace, done (estimate)').closest('div')!.textContent ?? '';
    expect(paceRow).toContain(pillDate);
  });
});
