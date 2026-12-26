// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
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

describe('a narrator who has gone on keeps the keyboard (#4663)', () => {
  let arrive: () => void;
  /** A body with a box, whose heading is there at once or arrives when told to. */
  function Card({ late }: { late: boolean }) {
    const [here, setHere] = useState(!late);
    arrive = () => act(() => setHere(true));
    return (
      <>
        {here && <h3 {...RAIL_HEADING}>Word</h3>}
        <input aria-label="Pronunciation" />
      </>
    );
  }
  const open = (late = false) =>
    render(
      <Host api={createMockApi()}>
        <Probe />
        <RailPanel body={() => <Card late={late} />} onClose={() => {}} />
      </Host>,
    );
  const box = () => screen.getByRole('textbox', { name: 'Pronunciation' });
  const tab = (name: string) => screen.getByRole('tab', { name });
  const heading = () => screen.getByRole('heading', { name: 'Word' });

  it.each([
    ['the box', box],
    ['another tab', () => tab('Notes')],
  ])('leaves %s focused within the wait', async (_, target) => {
    open();
    ask('pron');
    act(() => target().focus());
    await later();
    expect(document.activeElement).toBe(target());
  });

  it.each([
    ['the box', box],
    ['another tab', () => tab('Notes')],
  ])('leaves %s focused when the heading comes late', async (_, target) => {
    open(true);
    ask('pron');
    await later();
    act(() => target().focus());
    arrive();
    await later();
    expect(document.activeElement).toBe(target());
  });

  it('takes a late heading with nothing pressed, also from the tab a drawer focuses', async () => {
    open(true);
    ask('pron');
    await later();
    act(() => tab('Words').focus());
    arrive();
    await later();
    expect(document.activeElement).toBe(heading());
  });

  it.each([
    ['where the look-up was asked from', true],
    ['where the closing menu put it', false],
  ])('takes a late heading from %s', async (_, beforeAsk) => {
    open(true);
    const outside = document.body.appendChild(document.createElement('button'));
    if (beforeAsk) outside.focus();
    ask('pron');
    if (!beforeAsk) act(() => outside.focus());
    await later();
    arrive();
    await later();
    expect(document.activeElement).toBe(heading());
    outside.remove();
  });

  it.each([
    ['early', false],
    ['late', true],
  ])('keeps waiting at a Tab with focus nowhere, for a heading that comes %s', async (_, late) => {
    open(late);
    ask('pron');
    fireEvent.keyDown(document.body, { key: 'Tab' });
    await later();
    if (late) arrive();
    await later();
    expect(document.activeElement).toBe(heading());
  });

  it('stops waiting when a key takes focus from nowhere to something', async () => {
    open(true);
    const outside = document.body.appendChild(document.createElement('button'));
    ask('pron');
    fireEvent.keyDown(document.body, { key: 'Tab' });
    outside.focus();
    await later();
    arrive();
    await later();
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it('stops waiting at a key press on the selected tab, though not at a held key repeating or a modifier', async () => {
    open(true);
    ask('pron');
    await later();
    act(() => tab('Words').focus());
    fireEvent.keyDown(tab('Words'), { key: 'Enter', repeat: true });
    fireEvent.keyDown(tab('Words'), { key: 'Shift' });
    arrive();
    await later();
    expect(document.activeElement).toBe(heading());
  });

  it('leaves the selected tab after a key pressed on it', async () => {
    open(true);
    ask('pron');
    await later();
    act(() => tab('Words').focus());
    fireEvent.keyDown(tab('Words'), { key: 'ArrowRight' });
    arrive();
    await later();
    expect(document.activeElement).not.toBe(heading());
  });
});
