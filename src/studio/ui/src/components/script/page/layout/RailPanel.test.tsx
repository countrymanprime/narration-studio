// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../../api/mockApi';
import { useScriptView } from '../data/useScriptData';
import type { ScriptViewState } from '../data/scriptView';
import { RAIL_HEADING } from '../rail/railHeading';
import { Host } from '../tools/select/harness';
import { RailPanel, type RailTab } from './RailPanel';

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

let update: (patch: Partial<ScriptViewState>) => void;
function Probe() {
  [, update] = useScriptView((state) => state.tab);
  return null;
}
const later = () => act(async () => void (await vi.advanceTimersByTimeAsync(1000)));

/** The panel, where only the tabs named in `withHeading` show one. */
function mount(withHeading: readonly RailTab[]) {
  render(
    <Host api={createMockApi()}>
      <Probe />
      <RailPanel body={(tab) => (withHeading.includes(tab) ? <h3 {...RAIL_HEADING}>{tab}</h3> : <p>Could not be read.</p>)} onClose={() => {}} />
    </Host>,
  );
}
const ask = (tab: RailTab) => act(() => update({ tab, headingAsked: Math.random() }));

describe('the heading a look-up asks for (#4537)', () => {
  it('takes the keyboard', async () => {
    mount(['pron']);
    ask('pron');
    await later();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'pron' }));
  });

  it('is waited for no longer once the narrator goes to another tab', async () => {
    mount(['pron']);
    ask('bible');
    await later();
    act(() => update({ tab: 'pron' }));
    await later();
    expect(document.activeElement).toBe(document.body);
  });
});
