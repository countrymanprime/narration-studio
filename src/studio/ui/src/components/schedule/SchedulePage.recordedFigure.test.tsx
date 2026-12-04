// @vitest-environment jsdom
// The Schedule's chart point is the recorded figure at the page's EFFECTIVE words per finished hour (the narrator's own rate when chosen), the same figure Recording left is the other half of.
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { chaptersOf } from '../../api/chaptersOf';
import { installKit, mountSchedule } from './scheduleKit.test';
import { spokenMarked } from '../../clock';
import { hm } from './dates';
import { calc, milestoneStatus, recordedHoursOf, scheduleChapters } from './progress';
import { RATIO } from './estimates';

installKit();

describe('the Schedule chart on the narrator’s own rate', () => {
  it('draws today’s point and says the recorded figure at the own rate, and the projection starts at the dot', async () => {
    // Three chapters of 46,500 words with 36,000, 36,000 and 18,000 s on their tracks and no host value: the narrator's own rate is 139,500 words over 25 h, 5,580 an hour.
    const list = [0, 1, 2].map((i) => ({
      id: `c${i + 1}`,
      title: `Chapter ${i + 1}`,
      index: i,
      wordCount: 46500,
      status: 'recording' as const,
      contentKind: 'narration' as const,
      recordedSeconds: i < 2 ? 36000 : 18000,
    }));
    await mountSchedule({
      seed: { deadline: '2026-12-31', milestones: [{ name: 'Recorded', dueDate: '2026-12-31', measure: 'rec' }] },
      store: true,
      wrap: (base) => ({
        manuscriptChapters: async () => chaptersOf(list),
        productionPlan: async () => ({ ...(await base.productionPlan()), rateBasis: 'own' as const }),
      }),
    });
    const own = 139500 / 25;
    const chapters = scheduleChapters(list);
    const expected = recordedHoursOf(chapters, own);
    // At the standard rate the same chapters would read 99% of half an hour each: a different figure.
    expect(recordedHoursOf(chapters, 9300)).not.toBeCloseTo(expected);
    const sentence = await waitFor(() => {
      const text = document.querySelector('.sr-only[id]')?.textContent ?? '';
      expect(text).toContain('Recorded so far');
      return text;
    });
    expect(sentence).toContain(`Recorded so far: ${spokenMarked(hm(expected))} of the book’s ${spokenMarked(hm(139500 / own))} of finished audio`);
    // Recording left on the same page is the other half of it, at the same rate.
    const k = calc(chapters, new Date(2026, 9, 1), null, 0, own);
    expect(k.recLeft).toBeCloseTo((139500 / own - expected) * RATIO.rec);
    const dot = document.querySelector('[data-marker="today"]')!;
    const projection = document.querySelector('[data-line="projection"]')!;
    expect(Number(projection.getAttribute('y1'))).toBeCloseTo(Number(dot.getAttribute('cy')));
    expect(screen.getByText('Recording left')).toBeTruthy();
    // The milestone rows read the same own rate: the All recorded estimate is the one the own rate gives, not the standard rate's.
    const t0 = new Date(2026, 9, 1);
    const recorded = (rate: number) => milestoneStatus({ dueDate: '2026-12-31', measure: 'rec', done: false }, chapters, t0, rate, 0).sentence;
    expect(recorded(own)).not.toBe(recorded(9300));
    const row = screen.getByText('Recorded').closest('tr')!.querySelector('[data-status]')!.getAttribute('aria-label');
    expect(row).toBe(recorded(own));
  });
});
