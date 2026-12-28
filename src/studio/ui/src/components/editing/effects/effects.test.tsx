// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { useMemo, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { DawCapabilities } from '../../../api/contracts/daw';
import type { WordFx } from '../../../api/contracts/wordFx';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS, fxChainsSource } from '../../../fixtures/daw';
import { OverlayHost } from '../../../overlay/OverlayHost';
import { overlay } from '../../../overlay/overlayService';
import type { AlignmentPort } from '../../../ports/alignment';
import { createMockDawClient, type DawClient, type FxList, type FxRangeSettingChange } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { createJournal } from '../../../studio/journal/createJournal';
import { Drawer } from '../drawer/Drawer';
import { drawSections } from '../drawer/drawerSections';
import { summarize } from '../model';
import { EditingPageProvider, useEditingPage } from '../script/EditingPageState';
import { marksDoc } from '../script/scriptFixtures';
import { applyFxCommand, fxPlanFor } from '../range/fx/fxCommand';
import { fakeFxLog, listOf, withFxRange } from '../range/fx/fxFixtures';
import { useFxWords, type FxWords } from '../range/fx/useFxWords';
import { locator } from '../range/cut/cutFixtures';
import { planRange } from '../range/common/rangePlan';
import { AddEffect, SELECT_FIRST } from './AddEffect';
import { CoverageStrip } from './CoverageStrip';
import { EffectInspector } from './EffectInspector';
import { EffectHostProvider, type EffectHost } from './EffectSettings';
import { EffectsList } from './EffectsList';
import { capSentence, overCapSentence, capState, coverageOf, coverageOfEffects, FX_CAP_LABEL, FX_CAP_PCT, impactOf } from './effectsMath';
import { EffectsTab, effectsCount, type EffectsTabProps } from './EffectsTab';
import { MANY, ONE, TOTAL, wordFx } from './effectsFixtures';
import { OnWords } from './OnWords';
import { fxCapOf } from './useFxCap';
import { onPlayStart, startingPlay } from '../../../playback/onePlay';
import { forgetCompare, startCompare, stopCompare } from './compareRun';
import { registerEffectsSection } from './registerEffectsSection';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SOURCE = fxChainsSource('REAPER');
const LIST: FxList = { source: SOURCE, choices: [{ id: 'Podcast Voice.RfxChain', name: 'Podcast Voice.RfxChain' }] };
const doc = marksDoc();
const CHAINS = listOf(SOURCE, ['Podcast Voice.RfxChain']);

describe('coverage is the union of the effects that are on', () => {
  it('counts overlapping effects once and gives the figure as a share of the chapter', () => {
    const c = coverageOf(
      [
        { start: 0, end: 10 },
        { start: 5, end: 15 },
      ],
      100,
    );
    expect(c.segs).toEqual([
      { start: 0, end: 5, n: 1 },
      { start: 5, end: 10, n: 2 },
      { start: 10, end: 15, n: 1 },
    ]);
    expect(c.sec).toBe(15);
    expect(c.pct).toBe(15);
    expect(coverageOfEffects(MANY, [], TOTAL).sec).toBe(24);
    expect(coverageOfEffects(MANY, [], TOTAL).pct).toBe(12);
  });
  it('leaves out an effect whose words changed, and follows the audio when earlier audio is cut', () => {
    expect(coverageOfEffects([wordFx('s', { stale: true })], [], TOTAL).sec).toBe(0);
    expect(coverageOfEffects(ONE, [{ a: 0, b: 4, mode: 'close' }], TOTAL).segs).toEqual([{ start: 6, end: 18, n: 1 }]);
  });
  it('a bypassed effect does not count toward the coverage cap', () => {
    const fx2Off = MANY.map((f) => (f.id === 'fx2' ? { ...f, bypassed: true } : f));
    // fx1 (10 to 22) and fx3 (100 to 104) are on: 16 s, 8%. With fx2 counted it was 24 s, 12%, over the cap.
    expect(coverageOfEffects(fx2Off, [], TOTAL).sec).toBe(16);
    expect(coverageOfEffects(fx2Off, [], TOTAL).pct).toBe(8);
    // Turning fx3 on is judged against the effects that are on: fx1 alone with fx3 stays within the cap.
    const others = fx2Off.filter((f) => f.id !== 'fx3');
    expect(impactOf(others, [], TOTAL, { start: 100, end: 104 })).toMatchObject({ before: 6, after: 8, over: false });
    expect(capSentence(others, [], TOTAL, { start: 100, end: 104 })).toBe('');
    expect(impactOf(MANY.slice(0, 2), [], TOTAL, { start: 100, end: 104 }).over).toBe(true);
  });
  it('judges the figure against the cap: within, over, far over', () => {
    expect(capState(10, 10)).toBe('within');
    expect(capState(10.1, 10)).toBe('over');
    expect(capState(20.1, 10)).toBe('far');
  });
  it('the strip draws each effect span, and the figure and legend update when an effect is added or removed', () => {
    const view = render(<CoverageStrip effects={ONE} cuts={[]} total={TOTAL} selectedId={null} onSelect={() => {}} />);
    expect(screen.getByText('Effects cover 6.0% of this chapter')).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    view.rerender(<CoverageStrip effects={MANY} cuts={[]} total={TOTAL} selectedId={null} onSelect={() => {}} />);
    expect(screen.getByText('Effects cover 12.0% of this chapter')).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(4);
    expect(screen.getByText('2 or more')).toBeTruthy();
    view.rerender(<CoverageStrip effects={[]} cuts={[]} total={TOTAL} selectedId={null} onSelect={() => {}} />);
    expect(screen.getByText('Effects cover 0.0% of this chapter')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
  // Alignment audit R3ED-17: the 1-effect shade alone was all but invisible on the dark surface; every swatch now has a rim.
  it('draws each legend swatch with a rim, None included', () => {
    render(<CoverageStrip effects={ONE} cuts={[]} total={TOTAL} selectedId={null} onSelect={() => {}} />);
    for (const n of ['0', '1', '2']) {
      const swatch = document.querySelector<HTMLElement>(`[data-swatch="${n}"]`)!;
      expect(swatch.className).toContain('border');
      expect(swatch.style.borderColor).not.toBe('');
    }
  });
  it('shows the cap with its source and a stronger state when it is crossed far', () => {
    const view = render(<CoverageStrip effects={ONE} cuts={[]} total={TOTAL} selectedId={null} onSelect={() => {}} />);
    expect((screen.getByRole('textbox', { name: FX_CAP_LABEL }) as HTMLInputElement).value).toBe('10');
    expect(screen.getByText('Within the cap')).toBeTruthy();
    view.rerender(<CoverageStrip effects={MANY} cuts={[]} total={TOTAL} selectedId={null} onSelect={() => {}} />);
    expect(screen.getByText('Over the cap')).toBeTruthy();
    view.rerender(<CoverageStrip effects={ONE} cuts={[]} total={40} selectedId={null} onSelect={() => {}} />);
    expect(screen.getByText('Far over the cap')).toBeTruthy();
  });
});

describe('the list, the words and the inspector', () => {
  it('on-words-lists-each-effect-with-its-chain-words-and-place', () => {
    const select = vi.fn();
    const remove = vi.fn();
    render(<OnWords effects={MANY} cuts={[]} onSelect={select} onRemove={remove} />);
    const row = document.querySelector('[data-wfx="fx1"]') as HTMLElement;
    expect(row.textContent).toContain('Podcast Voice');
    expect(row.textContent).toContain('“The first” · 00:00:10.000 to\u00a000:00:22.000');
    expect(screen.getByText('On words · 3')).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: 'Select the words' }));
    expect(select).toHaveBeenCalledWith(MANY[0]);
    fireEvent.click(within(row).getByRole('button', { name: 'Remove the effect' }));
    expect(remove).toHaveBeenCalledWith(MANY[0]);
  });
  it('draws nothing for a chapter with no effects on words', () => {
    const { container } = render(<OnWords effects={[]} cuts={[]} onSelect={() => {}} onRemove={() => {}} />);
    expect(container.textContent).toBe('');
  });
  it('lists each effect with its range, what it is on and its share of the chapter', () => {
    render(<EffectsList effects={MANY} cuts={[]} total={TOTAL} selectedId="fx2" onSelect={() => {}} />);
    const rows = [...document.querySelectorAll('[data-fxr]')];
    expect(rows.map((r) => r.getAttribute('data-fxr'))).toEqual(['fx1', 'fx2', 'fx3']);
    expect(rows[0].closest('tr')?.textContent).toContain('00:00:10.000 to\u00a000:00:22.000');
    expect(rows[0].closest('tr')?.textContent).toContain('6.0%');
    expect(rows[1].getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Effects · 3')).toBeTruthy();
  });
  // Alignment audit R3ED-7, XED-13: the inspected row was not marked, and a long name wrapped the row to two lines.
  it('marks the row the inspector shows, cuts a long name to one line with the name as its hint, and scrolls sideways', () => {
    render(<EffectsList effects={MANY} cuts={[]} total={TOTAL} selectedId="fx2" onSelect={() => {}} />);
    const rows = [...document.querySelectorAll('[data-fxr]')].map((b) => b.closest('tr')!);
    expect(rows.map((r) => r.getAttribute('aria-current'))).toEqual([null, 'true', null]);
    const name = within(rows[1]).getByText('Warmth');
    expect(name.className).toContain('truncate');
    expect(name.getAttribute('title')).toBe('Warmth');
    expect(screen.getByRole('table').parentElement!.className).toContain('overflow-x-auto');
  });
  it('says so when there are none', () => {
    render(<EffectsList effects={[]} cuts={[]} total={TOTAL} selectedId={null} onSelect={() => {}} />);
    expect(screen.getByText('No effects on this chapter yet.')).toBeTruthy();
  });
  it('inspector-controls-the-daw-cannot-do-are-disabled-with-a-reason: Remove works', () => {
    const remove = vi.fn();
    render(
      <ApiProvider api={createMockApi()}>
        <EffectInspector fx={MANY[0]} cuts={[]} total={TOTAL} dawName="REAPER" onRemove={remove} />
      </ApiProvider>,
    );
    expect(screen.getByText('Podcast Voice', { selector: 'h3' })).toBeTruthy();
    // Alignment audit XED-14: the chain is the heading, not a fact again; Show in REAPER sits in the Preview and Compare row.
    expect(screen.getAllByText('Podcast Voice')).toHaveLength(1);
    expect(screen.queryByText('Chain')).toBeNull();
    const previewRow = (screen.getByRole('button', { name: 'Preview' }) as HTMLElement).parentElement!;
    expect(within(previewRow).getByRole('button', { name: 'Show in REAPER' })).toBeTruthy();
    expect(within(previewRow).queryByRole('button', { name: 'Remove this effect' })).toBeNull();
    expect(screen.getByText('“The first”')).toBeTruthy();
    expect(screen.getByText('6.0% of this chapter')).toBeTruthy();
    for (const name of ['Settings', 'Preview', 'Compare']) {
      const b = screen.getByRole('button', { name }) as HTMLButtonElement;
      expect(b.disabled).toBe(true);
      expect(document.getElementById(b.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Not available in REAPER.');
    }
    const bypass = screen.getByRole('checkbox', { name: 'Bypass this effect' });
    expect(bypass.hasAttribute('disabled') || bypass.getAttribute('aria-disabled') === 'true' || bypass.hasAttribute('data-disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Remove this effect' }));
    expect(remove).toHaveBeenCalledWith(MANY[0]);
  });
});

describe('the inspector header and Show in the DAW', () => {
  const inspect = (step?: { at: number; of: number; to: (by: -1 | 1) => void }, over: { daw?: DawClient; goTo?: () => Promise<unknown> } = {}) =>
    render(
      <ApiProvider api={{ ...createMockApi(), ...(over.goTo ? { workspaceGoTo: over.goTo } : {}) } as ReturnType<typeof createMockApi>}>
        <PortOverrides clients={{ daw: over.daw ?? createMockDawClient(DAW_SETUPS.reaper) }}>
          <EffectHostProvider
            value={{
              chapterId: 'chapter-1',
              locator,
              journal: createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' }),
              effects: MANY,
              onEffects: () => {},
              play: () => {},
              stop: () => {},
            }}
          >
            <EffectInspector fx={MANY[1]} cuts={[]} total={TOTAL} dawName="REAPER" onRemove={() => {}} step={step} />
          </EffectHostProvider>
        </PortOverrides>
      </ApiProvider>,
    );
  const off = (el: HTMLElement) => el.getAttribute('aria-disabled') === 'true';

  it('steps to the previous and next effect, and is off at either end', () => {
    const to = vi.fn();
    inspect({ at: 1, of: 3, to });
    fireEvent.click(screen.getByRole('button', { name: 'Previous effect' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next effect' }));
    expect(to.mock.calls).toEqual([[-1], [1]]);
    cleanup();
    inspect({ at: 0, of: 3, to });
    expect(off(screen.getByRole('button', { name: 'Previous effect' }))).toBe(true);
    expect(off(screen.getByRole('button', { name: 'Next effect' }))).toBe(false);
    cleanup();
    inspect({ at: 2, of: 3, to });
    expect(off(screen.getByRole('button', { name: 'Next effect' }))).toBe(true);
  });

  it('moves the DAW to the effect’s first word and says where it went', async () => {
    const goTo = vi.fn(async () => ({ outcome: 'navigated' as const, projectTime: 100 }));
    const toast = vi.spyOn(overlay, 'toast');
    inspect(undefined, { goTo });
    const button = await screen.findByRole('button', { name: 'Show in REAPER' });
    await waitFor(() => expect(off(button)).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(goTo).toHaveBeenCalledWith('chapter-1', expect.any(Number)));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Moved to .* in REAPER\.$/)));
    toast.mockRestore();
  });

  it('is off, with the DAW’s sentence, when the DAW cannot navigate', async () => {
    const stuck = {
      ...DAW_SETUPS.reaper,
      capabilities: { ...DAW_SETUPS.reaper.capabilities, navigate: { level: 'unavailable', available: false, message: 'Navigation is off.' } },
    } as unknown as DawCapabilities;
    inspect(undefined, { daw: createMockDawClient(stuck) });
    const button = await screen.findByRole('button', { name: 'Show in REAPER' });
    await waitFor(() => expect(off(button)).toBe(true));
  });
});

describe('Add effect', () => {
  const add = (over: Partial<Parameters<typeof AddEffect>[0]> = {}) => {
    const onAdd = vi.fn();
    render(<AddEffect hasSelection reason="" impact={{ before: 6, after: 7, over: false, far: false }} list={LIST} onAdd={onAdd} {...over} />);
    return onAdd;
  };
  it('add-effect-needs-a-selection: with no words it is off and says so', () => {
    const onAdd = add({ hasSelection: false, impact: null });
    const b = screen.getByRole('button', { name: 'Add effect' });
    expect(b.getAttribute('aria-disabled')).toBe('true');
    expect(b.getAttribute('aria-description')).toBe(SELECT_FIRST);
    fireEvent.click(b);
    expect(onAdd).not.toHaveBeenCalled();
  });
  it('with a selection it asks for the question, and shows what coverage becomes', () => {
    const onAdd = add();
    expect(document.querySelector('[data-impact]')?.textContent).toBe('Coverage 6.0% → 7.0%');
    fireEvent.click(screen.getByRole('button', { name: 'Add effect' }));
    expect(onAdd).toHaveBeenCalledOnce();
  });
  it('a DAW that cannot shows its own reason and keeps the control, disabled', () => {
    add({ reason: 'REAPER is not running.' });
    expect(screen.getByRole('button', { name: 'Add effect' }).getAttribute('aria-description')).toBe('REAPER is not running.');
  });
  it('lists the DAW’s own chains under their source', () => {
    add();
    expect(within(screen.getByRole('group', { name: SOURCE })).getByText('Podcast Voice.RfxChain')).toBeTruthy();
  });
  it('over the cap nothing is drawn over the button: the question it opens says it', () => {
    add({ impact: { before: 9, after: 12, over: true, far: false } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add effect' }).getAttribute('aria-disabled')).toBeNull();
  });
  it('the command refuses without the confirmation over the cap', () => {
    const range = summarize(doc, ['p-1:0', 'p-1:1'], [], (t) => t).ranges[0];
    expect(capSentence(MANY, [], TOTAL, { start: 50, end: 70 })).toBe('This takes coverage from 12.0% to 22.0%, over the 10.0% cap.');
    expect(capSentence(ONE, [], TOTAL, range)).toBe('');
    // 22% is more than twice the 10% cap, and the question says so.
    expect(overCapSentence(MANY, [], TOTAL, { start: 50, end: 70 }, 10)).toBe(
      'This takes coverage from 12.0% to 22.0%, over the 10.0% cap. That is more than twice the cap.',
    );
    expect(overCapSentence(ONE, [], TOTAL, range)).toBe('');
    expect(impactOf(MANY, [], TOTAL, { start: 50, end: 70 }).far).toBe(true);
    const plan = planRange(withFxRange(DAW_SETUPS.reaper, 'native'), 'fx_range');
    const summary = summarize(doc, ['p-1:0', 'p-1:1'], [], (t) => t);
    const result = fxPlanFor({ plan, summary, locator, effects: [], cap: () => capSentence(MANY, [], TOTAL, { start: 50, end: 70 }) });
    expect(result.over?.cap).toContain('over the 10.0% cap');
    if (plan.kind === 'refused') throw new Error('plan');
    const log = fakeFxLog();
    const daw = createMockDawClient(withFxRange(DAW_SETUPS.reaper, 'native'));
    const command = applyFxCommand({ daw, log, onEffects: () => {} }, plan, {
      chapterId: 'chapter-1',
      range: summary.ranges[0],
      chain: { id: 'Podcast Voice.RfxChain', name: 'Podcast Voice' },
      source: SOURCE,
      locator,
      needsOver: true,
      confirmedOver: false,
    });
    return expect(command.run()).resolves.toMatchObject({ ok: false, refusal: { code: 'needs_confirm' } });
  });
});

let dawSetup: DawCapabilities;
let fxStub: EffectsTabProps['fx'];
let selectWords: EffectsTabProps['onSelectWords'] & ReturnType<typeof vi.fn>;
const base = (over: Partial<EffectsTabProps> = {}): EffectsTabProps => ({
  doc,
  effects: MANY,
  cuts: [],
  total: TOTAL,
  selected: [],
  fx: fxStub,
  onSelectWords: selectWords,
  ...over,
});
const withApi = (node: React.ReactNode) => (
  <ApiProvider api={{ ...createMockApi(), dawCapabilities: async () => dawSetup, subscribeDawCapabilities: () => () => {} }}>{node}</ApiProvider>
);

beforeEach(() => {
  dawSetup = DAW_SETUPS.reaper;
  selectWords = vi.fn() as typeof selectWords;
  fxStub = { list: LIST, ask: vi.fn(), remove: vi.fn(async () => {}), refusalOf: () => '' };
});

describe('the tab', () => {
  it('click-on-the-strip-selects-the-effect-and-shows-it-in-the-inspector', async () => {
    render(withApi(<EffectsTab {...base()} />));
    const inspector = () => screen.getByRole('region', { name: 'Effect' });
    expect(within(inspector()).getByText('Podcast Voice', { selector: 'h3' })).toBeTruthy();
    fireEvent.click(document.querySelector('button[data-fx="fx3"]') as HTMLElement);
    expect(within(inspector()).getByText('De-ess', { selector: 'h3' })).toBeTruthy();
    expect(within(inspector()).getByText('“Second”')).toBeTruthy();
    expect(within(inspector()).getByText('00:01:40.000 to 00:01:44.000')).toBeTruthy();
    expect(within(inspector()).getByText('2.0% of this chapter')).toBeTruthy();
  });
  // Alignment audit R3ED-7: with words selected the inspector showed the first effect, not the one on the selection.
  it('inspects the effect on the selected words, and a row picked after that wins until the selection changes', () => {
    const view = render(withApi(<EffectsTab {...base({ selected: ['p-2:0'] })} />));
    const inspector = () => screen.getByRole('region', { name: 'Effect' });
    expect(within(inspector()).getByText('De-ess', { selector: 'h3' })).toBeTruthy();
    fireEvent.click(document.querySelector('[data-fxr="fx1"]') as HTMLElement);
    expect(within(inspector()).getByText('Podcast Voice', { selector: 'h3' })).toBeTruthy();
    view.rerender(withApi(<EffectsTab {...base({ selected: ['p-1:2'] })} />));
    expect(within(inspector()).getByText('Warmth', { selector: 'h3' })).toBeTruthy();
  });
  it('Select the words and Remove the effect go through the page', () => {
    render(withApi(<EffectsTab {...base()} />));
    const row = document.querySelector('[data-wfx="fx2"]') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Select the words' }));
    expect(selectWords).toHaveBeenCalledWith(['p-1:1', 'p-1:2']);
    fireEvent.click(within(row).getByRole('button', { name: 'Remove the effect' }));
    expect(fxStub.remove).toHaveBeenCalledWith(MANY[1]);
  });
  it('add-effect-needs-a-selection and, with one, opens the question', () => {
    const view = render(withApi(<EffectsTab {...base()} />));
    expect(screen.getByRole('button', { name: 'Add effect' }).getAttribute('aria-description')).toBe(SELECT_FIRST);
    view.rerender(withApi(<EffectsTab {...base({ effects: ONE, selected: ['p-2:0', 'p-2:1'] })} />));
    fireEvent.click(screen.getByRole('button', { name: 'Add effect' }));
    expect(fxStub.ask).toHaveBeenCalledWith(['p-2:0', 'p-2:1'], undefined, expect.any(Function));
  });
  it('a DAW that cannot add shows the capability’s reason as a note', () => {
    fxStub = { ...fxStub, refusalOf: () => 'REAPER cannot add effects to a range here.' };
    render(withApi(<EffectsTab {...base({ effects: ONE, selected: ['p-2:0'] })} />));
    expect(screen.getByRole('button', { name: 'Add effect' }).getAttribute('aria-description')).toBe('REAPER cannot add effects to a range here.');
  });
  it('the cap can be changed and the state follows it', async () => {
    const api = createMockApi();
    render(
      <ApiProvider api={{ ...api, dawCapabilities: async () => dawSetup, subscribeDawCapabilities: () => () => {} }}>
        <EffectsTab {...base({ selected: ['p-1:0', 'p-1:1', 'p-1:2', 'p-1:3', 'p-1:4', 'p-1:5', 'p-1:6', 'p-1:7', 'p-1:8'], total: 40 })} />
      </ApiProvider>,
    );
    const field = () => screen.getByRole('textbox', { name: FX_CAP_LABEL }) as HTMLInputElement;
    await waitFor(() => expect(field().disabled).toBe(false));
    expect(field().value).toBe('10');
    expect(screen.getByText('Far over the cap')).toBeTruthy();
    fireEvent.change(field(), { target: { value: '90' } });
    expect(screen.getByText('Within the cap')).toBeTruthy();
    fireEvent.change(field(), { target: { value: '40' } });
    expect(screen.getByText('Over the cap')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(async () => expect(fxCapOf(await api.settingsForScope('project'))).toBe(40));
  });
  it('a refused save puts the cap back and says why; a host without the field keeps the default', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    const api = createMockApi();
    const saveSettings = vi.fn(async () => {
      throw new Error('setting fx_cap_pct must be between 1 and 100 %');
    });
    render(
      <ApiProvider api={{ ...api, saveSettings, dawCapabilities: async () => dawSetup, subscribeDawCapabilities: () => () => {} }}>
        <EffectsTab {...base()} />
      </ApiProvider>,
    );
    const field = () => screen.getByRole('textbox', { name: FX_CAP_LABEL }) as HTMLInputElement;
    await waitFor(() => expect(field().disabled).toBe(false));
    fireEvent.change(field(), { target: { value: '50' } });
    // A toast, which the re-read of the stored cap does not take away.
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'The effect cap was not saved: setting fx_cap_pct must be between 1 and 100 %',
        expect.objectContaining({ tone: 'error' }),
      ),
    );
    fireEvent.blur(field());
    await waitFor(() => expect(field().value).toBe('10'));
    expect(screen.getByText('Over the cap')).toBeTruthy();
    expect(saveSettings).toHaveBeenCalledWith('Editing', 'project', { fx_cap_pct: '50' });
    expect(fxCapOf({})).toBe(FX_CAP_PCT);
  });
  it('over the cap, Add effect asks with the cap’s sentence', () => {
    const many = ['p-1:0', 'p-1:1', 'p-1:2', 'p-1:3', 'p-1:4', 'p-1:5', 'p-1:6', 'p-1:7', 'p-1:8'];
    render(withApi(<EffectsTab {...base({ selected: many, total: 40 })} />));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add effect' }));
    const cap = vi.mocked(fxStub.ask).mock.calls.at(-1)![2]!;
    const range = summarize(doc, many, [], (t) => t).ranges[0];
    expect(cap(range)).toContain('over the 10.0% cap');
  });
  it('recorder-and-audacity-wording: the built-in recorder names itself; Audacity lists its macros under its source', async () => {
    dawSetup = DAW_SETUPS.builtin;
    const view = render(withApi(<EffectsTab {...base()} />));
    await waitFor(() => expect(screen.getAllByText('Not available in the built-in recorder.').length).toBe(3));
    view.unmount();
    dawSetup = DAW_SETUPS.audacity;
    fxStub = { ...fxStub, list: { source: 'Your Audacity macros', choices: [{ id: 'Normalize', name: 'Normalize' }] } };
    render(withApi(<EffectsTab {...base()} />));
    await waitFor(() => expect(screen.getAllByText('Not available in Audacity.').length).toBe(3));
    expect(within(screen.getByRole('group', { name: 'Your Audacity macros' })).getByText('Normalize')).toBeTruthy();
  });
});

describe('the drawer', () => {
  it('tab-count-matches: the tab wears the number of effects and the section is registered through the registry', () => {
    const off = registerEffectsSection({ effects: MANY, cuts: [], total: TOTAL, selected: [], fx: fxStub, onSelectWords: selectWords });
    const tabs = [
      ['cleanup', 'Clean up'],
      ['effects', 'Effects'],
    ] as const;
    render(
      withApi(
        <Drawer
          doc={doc}
          chapterId="chapter-1"
          tab="effects"
          tabs={tabs}
          counts={{ effects: effectsCount(MANY) }}
          onTab={() => {}}
          onClose={() => {}}
          flagKind={null}
          onReview={() => {}}
          strip={{} as never}
        />,
      ),
    );
    expect(screen.getByRole('tab', { name: 'Effects · 3' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Effects' })).toBeTruthy();
    off();
    expect(drawSections('effects', { doc, chapterId: 'chapter-1' })).toHaveLength(0);
  });
});

describe('the page’s own Add FX and Remove', () => {
  let fx: FxWords | undefined;
  let removed: unknown[];
  const alignment: AlignmentPort = {
    heard: () => Promise.reject(new Error('not used')),
    snap: (_c, _g, t) => Promise.resolve({ snapped: true, time: t, moved: 0 }),
  };
  function Inner({ effects, setEffects }: { effects: WordFx[]; setEffects: (e: WordFx[]) => void }) {
    const page = useEditingPage();
    fx = useFxWords({
      journal: createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' }),
      chapterId: 'chapter-1',
      chapterName: 'Chapter 1',
      effects,
      cuts: [],
      locator,
      onEffects: setEffects,
      chains: CHAINS,
    });
    return <EffectsTab doc={page.doc} effects={effects} cuts={[]} total={TOTAL} selected={page.selected} fx={fx} onSelectWords={() => {}} />;
  }
  function Harness() {
    const [effects, setEffects] = useState<WordFx[]>(ONE);
    const d = useMemo(() => marksDoc(), []);
    return (
      <EditingPageProvider doc={d}>
        <Inner effects={effects} setEffects={setEffects} />
      </EditingPageProvider>
    );
  }
  it('Remove takes the effect off through the DAW and the record, and the figure follows', async () => {
    removed = [];
    const base = createMockDawClient(withFxRange(DAW_SETUPS.reaper, 'native'));
    const daw: DawClient = { ...base, removeFxFromRange: (r) => (removed.push(r), base.removeFxFromRange(r)) };
    const log = fakeFxLog();
    log.effects.push(ONE[0]);
    vi.spyOn(overlay, 'toastUndo');
    render(
      <ApiProvider api={Object.assign(createMockApi(), log)}>
        <PortOverrides clients={{ daw, alignment }}>
          <Harness />
          <OverlayHost />
        </PortOverrides>
      </ApiProvider>,
    );
    expect(screen.getByText('Effects cover 6.0% of this chapter')).toBeTruthy();
    await waitFor(() => expect(fx?.plan?.kind).toBe('daw'));
    await act(async () => {
      fireEvent.click(within(document.querySelector('[data-wfx="fx1"]') as HTMLElement).getByRole('button', { name: 'Remove the effect' }));
    });
    expect(removed).toHaveLength(1);
    await waitFor(() => expect(screen.getByText('Effects cover 0.0% of this chapter')).toBeTruthy());
    expect(log.effects).toHaveLength(0);
  });
});

describe('the inspector with a DAW that has the commands', () => {
  const target = { chapterId: 'chapter-1', firstToken: 0, lastToken: 1, chainName: 'Podcast Voice.RfxChain' };
  let sets: FxRangeSettingChange[];
  let bypasses: boolean[];
  let bypassed: boolean;
  let plays: [number, number][];
  let compares: unknown[];
  let stopsInDaw: number;
  let pageStops: number;
  let shown: WordFx[][];
  let log: ReturnType<typeof fakeFxLog>;
  let journal: ReturnType<typeof createJournal>;
  const host = (over: Partial<EffectHost> = {}): EffectHost => ({
    chapterId: 'chapter-1',
    locator,
    journal,
    effects: MANY,
    onEffects: (effects) => void shown.push(effects),
    play: (from, to) => void plays.push([from, to]),
    stop: () => void pageStops++,
    ...over,
  });
  const dawWith = (setup: DawCapabilities): DawClient => {
    const base = createMockDawClient(setup);
    return {
      ...base,
      fxRangeParams: async (t) => ({ ...(await base.fxRangeParams(t)), bypassed }),
      setFxRangeParam: (c) => (sets.push(c), base.setFxRangeParam(c)),
      bypassFxRange: (t, b) => ((bypassed = b), bypasses.push(b), base.bypassFxRange(t, b)),
      compareFxRange: (t) => (compares.push(t), base.compareFxRange(t)),
      stopFxCompare: () => (stopsInDaw++, base.stopFxCompare()),
    };
  };
  const show = (fx: WordFx, daw: DawClient, h: EffectHost = host()) => {
    const api = { ...createMockApi(), ...log, dawCapabilities: async () => DAW_SETUPS.reaper };
    const tree = (shown: WordFx) => (
      <ApiProvider api={api}>
        <PortOverrides clients={{ daw }}>
          <EffectHostProvider value={h}>
            <EffectInspector fx={shown} cuts={[]} total={TOTAL} dawName="REAPER" onRemove={() => {}} />
          </EffectHostProvider>
          <OverlayHost />
        </PortOverrides>
      </ApiProvider>
    );
    const view = render(tree(fx));
    return { ...view, showEffect: (next: WordFx) => view.rerender(tree(next)) };
  };
  const inspector = () => within(screen.getByRole('region', { name: 'Effect' }));
  beforeEach(() => {
    sets = [];
    bypasses = [];
    plays = [];
    compares = [];
    stopsInDaw = 0;
    pageStops = 0;
    forgetCompare();
    shown = [];
    bypassed = false;
    log = fakeFxLog();
    log.effects.push(...MANY.map((f) => ({ ...f })));
    journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' });
  });

  it('changes a setting, bypasses, previews and compares an effect, and asks before turning one on over the cap', async () => {
    const daw = dawWith(withFxRange(DAW_SETUPS.reaper, 'native'));
    const view = show(MANY[0], daw, host({ effects: ONE }));
    // The settings the DAW lists: a stepped one is a number field, a continuous one a slider.
    const mode = (await screen.findByRole('textbox', { name: 'Mode' })) as HTMLInputElement;
    expect(screen.getByRole('slider', { name: 'Gain' })).toBeTruthy();
    // A change is one DAW call and one journal entry.
    fireEvent.change(mode, { target: { value: '2' } });
    await waitFor(() => expect(sets).toEqual([{ ...target, fx: 0, index: 1, value: 2 }]));
    await waitFor(async () => expect((await journal.entries()).map((e) => e.label)).toEqual(['Set Mode of Podcast Voice to 2']));
    // Bypass is one DAW call and one entry; the box follows the DAW.
    const box = screen.getByRole('checkbox', { name: 'Bypass this effect' });
    fireEvent.click(box);
    await waitFor(() => expect(bypasses).toEqual([true]));
    await waitFor(() => expect(box.getAttribute('aria-checked')).toBe('true'));
    expect((await journal.entries())[0].label).toBe('Bypassed Podcast Voice');
    // Turning it back on while it stays inside the cap needs no question.
    fireEvent.click(box);
    await waitFor(() => expect(bypasses).toEqual([true, false]));
    // Preview plays the effect's words with 2 s either side.
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(plays).toEqual([[8, 24]]);
    view.unmount();
    cleanup();

    // fx3 sits apart; the other two cover 10%, so turning fx3 on takes the chapter to 12%, over the 10% cap: it asks first.
    bypassed = true;
    bypasses = [];
    show(MANY[2], daw);
    const off = await screen.findByRole('checkbox', { name: 'Bypass this effect' });
    await waitFor(() => expect(off.getAttribute('aria-checked')).toBe('true'));
    const confirm = vi.spyOn(overlay, 'confirm').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    fireEvent.click(off);
    expect(confirm).toHaveBeenCalledWith({
      title: 'Turn this effect on?',
      body: 'Turning this on takes coverage over the 10.0% cap.',
      confirmLabel: 'Turn on anyway',
    });
    // A second press while the question is up does not ask again.
    fireEvent.click(off);
    expect(confirm).toHaveBeenCalledTimes(1);
    await act(async () => {});
    expect(bypasses).toEqual([]);
    fireEvent.click(off);
    await waitFor(() => expect(bypasses).toEqual([false]));
    confirm.mockRestore();
  });

  it('a slider sends the one value it was let go on', async () => {
    show(MANY[0], dawWith(withFxRange(DAW_SETUPS.reaper, 'native')));
    const gain = await screen.findByRole('slider', { name: 'Gain' });
    fireEvent.change(gain, { target: { value: '4.8' } });
    fireEvent.change(gain, { target: { value: '9.6' } });
    expect(sets).toEqual([]);
    fireEvent.keyUp(gain, { key: 'ArrowRight' });
    await waitFor(() => expect(sets).toEqual([{ ...target, fx: 0, index: 0, value: 9.6 }]));
  });

  it('Compare plays the effect on and then off through the DAW', async () => {
    const daw = dawWith(withFxRange(DAW_SETUPS.reaper, 'native'));
    show(MANY[0], daw);
    await screen.findByRole('textbox', { name: 'Mode' });
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    // The DAW plays both passes itself: the page's own playback stops, and nothing is bypassed from the page.
    await waitFor(() => expect(compares).toEqual([target]));
    expect(pageStops).toBe(1);
    expect(plays).toEqual([]);
    expect(bypasses).toEqual([]);
    expect((await inspector().findByRole('status')).textContent).toBe('With the effect');
    await waitFor(() => expect(inspector().getByRole('status').textContent).toBe('Without the effect'), { timeout: 2000 });
    await waitFor(() => expect(inspector().queryByRole('status')).toBeNull(), { timeout: 2000 });
    expect(screen.getByRole('button', { name: 'Compare' }).hasAttribute('disabled')).toBe(false);
    expect(stopsInDaw).toBe(0);
  });

  it('Compare is one journal entry with one Undo', async () => {
    const daw = dawWith(withFxRange(DAW_SETUPS.reaper, 'native'));
    show(MANY[0], daw);
    await screen.findByRole('textbox', { name: 'Mode' });
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    await inspector().findByRole('status');
    // Stopping early asks the DAW to stop and put the effect back; the Compare stays one entry.
    fireEvent.click(screen.getByRole('button', { name: 'Stop comparing' }));
    await waitFor(() => expect(stopsInDaw).toBe(1));
    await waitFor(() => expect(inspector().queryByRole('status')).toBeNull());
    const entries = await journal.entries();
    // Behaviour changed (#3016): not a `daw` entry. A Compare adds no undo point, so the DAW has no last action to be asked about and the journal
    // refused its Undo every time it asked; Undo now goes through the effect's own record (the `sameThing` order check still applies).
    expect(entries.map((e) => [e.label, e.daw, e.undoable])).toEqual([['Compared Podcast Voice with and without', false, true]]);
    // One Undo stops any Compare still playing and leaves the effect as it was before (on): no record changes.
    expect(await journal.undo(entries[0].id)).toMatchObject({ ok: true });
    expect(stopsInDaw).toBe(2);
    expect(bypasses).toEqual([false]);
    expect(await journal.entries()).toEqual([]);
    expect(log.effects.find((f) => f.id === 'fx1')?.bypassed).toBe(false);
  });

  // #4139: one thing plays at a time, the DAW's Compare included.
  it('ends a Compare when something else starts to play, and holds that play until the DAW has stopped', async () => {
    show(MANY[0], dawWith(withFxRange(DAW_SETUPS.reaper, 'native')));
    await screen.findByRole('textbox', { name: 'Mode' });
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    await inspector().findByRole('status');
    let waited: Promise<unknown> | undefined;
    act(() => void (waited = startingPlay()));
    expect(waited).toBeDefined();
    await act(async () => void (await waited));
    expect(stopsInDaw).toBe(1);
    expect(inspector().queryByRole('status')).toBeNull();
    // With no Compare running there is nothing to stop or wait for.
    expect(startingPlay()).toBeUndefined();
  });

  it('stops the other players as a Compare starts, and stops a Compare the DAW has not answered yet', async () => {
    const base = dawWith(withFxRange(DAW_SETUPS.reaper, 'native'));
    let answer = (): void => undefined;
    const daw: DawClient = {
      ...base,
      compareFxRange: (range) =>
        new Promise((resolve) => {
          answer = () => void base.compareFxRange(range).then(resolve);
        }),
    };
    const other = vi.fn();
    const leave = onPlayStart(other);
    show(MANY[0], daw);
    await screen.findByRole('textbox', { name: 'Mode' });
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    expect(other).toHaveBeenCalledTimes(1);
    leave();
    let waited: Promise<unknown> | undefined;
    act(() => void (waited = startingPlay()));
    // The stop goes to the DAW after the Compare it stops, not before it.
    expect(stopsInDaw).toBe(0);
    await act(async () => {
      answer();
      await waited;
    });
    expect(stopsInDaw).toBe(1);
    expect(inspector().queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Compare' })).toBeTruthy();
  });

  it('holds every play until the stop has landed, and a Compare asked meanwhile waits for it too', async () => {
    const base = dawWith(withFxRange(DAW_SETUPS.reaper, 'native'));
    const order: string[] = [];
    let landed = (): void => undefined;
    const daw: DawClient = {
      ...base,
      compareFxRange: (range) => (order.push('compare'), base.compareFxRange(range)),
      stopFxCompare: () =>
        new Promise((resolve) => {
          order.push('stop');
          landed = () => void base.stopFxCompare().then(resolve);
        }),
    };
    show(MANY[0], daw);
    await screen.findByRole('textbox', { name: 'Mode' });
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    await inspector().findByRole('status');
    fireEvent.click(screen.getByRole('button', { name: 'Stop comparing' }));
    await waitFor(() => expect(order).toEqual(['compare', 'stop']));
    // A second and a third play, while that stop is still out, are held by it as the first would be.
    expect(startingPlay()).toBeDefined();
    expect(startingPlay()).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    await act(async () => void (await Promise.resolve()));
    expect(order).toEqual(['compare', 'stop']);
    await act(async () => landed());
    await waitFor(() => expect(order).toEqual(['compare', 'stop', 'compare']));
  });

  it.each([
    ['the inspector goes (the drawer closed, another tab)', (view: ReturnType<typeof show>) => view.unmount()],
    ['another effect is shown', (view: ReturnType<typeof show>) => view.showEffect(MANY[1])],
  ])('stops the Compare when %s', async (_name, leave) => {
    const view = show(MANY[0], dawWith(withFxRange(DAW_SETUPS.reaper, 'native')));
    await screen.findByRole('textbox', { name: 'Mode' });
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    await inspector().findByRole('status');
    // Leaving alone tells the DAW to stop: no play starts here that would stop it instead.
    act(() => void leave(view));
    await waitFor(() => expect(stopsInDaw).toBe(1));
  });

  it('reads the effect again when a Compare ends, in an inspector that did not start it', async () => {
    const base = dawWith(withFxRange(DAW_SETUPS.reaper, 'native'));
    let reads = 0;
    const daw: DawClient = { ...base, fxRangeParams: (range) => (reads++, base.fxRangeParams(range)) };
    show(MANY[0], daw);
    await screen.findByRole('textbox', { name: 'Mode' });
    const before = reads;
    // A Compare another inspector started, stopped while this one is shown.
    await act(async () => void startCompare({ send: async () => 60, stop: async () => undefined }));
    await act(async () => void (await stopCompare()));
    await waitFor(() => expect(reads).toBeGreaterThan(before));
  });

  it('a refused Compare adds no entry and says why', async () => {
    const base = dawWith(withFxRange(DAW_SETUPS.reaper, 'native'));
    const daw: DawClient = {
      ...base,
      compareFxRange: async () => ({
        result: { ok: false, changed: false, message: 'gone', undoSteps: 0, refused: 'That effect is gone.', code: 'stale' },
        pass: 0,
      }),
    };
    const toast = vi.spyOn(overlay, 'toast');
    show(MANY[0], daw);
    await screen.findByRole('textbox', { name: 'Mode' });
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('That effect is gone.', { tone: 'error' }));
    expect(inspector().queryByRole('status')).toBeNull();
    expect(await journal.entries()).toEqual([]);
  });

  // #3016: a setting change, a bypass and turning back on each name the DAW action they left, so the journal can ask the DAW before it undoes them.
  it('Undo of a setting, a bypass and a turn-on asks the DAW about the action each one left', async () => {
    const asked: unknown[] = [];
    journal = createJournal({
      dawName: () => 'REAPER',
      dawLastAction: async (action) => {
        asked.push(action);
        return 'this';
      },
    });
    const daw = dawWith(withFxRange(DAW_SETUPS.reaper, 'native'));
    show(MANY[0], daw, host({ effects: ONE }));
    const mode = (await screen.findByRole('textbox', { name: 'Mode' })) as HTMLInputElement;
    fireEvent.change(mode, { target: { value: '2' } });
    await waitFor(async () => expect((await journal.entries()).length).toBe(1));
    const box = screen.getByRole('checkbox', { name: 'Bypass this effect' });
    fireEvent.click(box);
    await waitFor(async () => expect((await journal.entries()).length).toBe(2));
    await waitFor(() => expect(box.getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(box);
    await waitFor(async () => expect((await journal.entries()).length).toBe(3));
    // Reading the entries asks the DAW about each one too; only the asks an Undo makes are counted.
    const newestFirst = await journal.entries();
    asked.length = 0;
    for (const entry of newestFirst) {
      const undone = await journal.undo(entry.id);
      expect(undone, entry.label + ' ' + JSON.stringify(undone)).toMatchObject({ ok: true });
    }
    expect(asked).toEqual([
      { kind: 'enable_fx', steps: 1 },
      { kind: 'bypass_fx', steps: 1 },
      { kind: 'set_fx_param', steps: 1 },
    ]);
  });

  it('Bypass is kept with the effect, so the figure leaves it out, and one Undo turns it on in the DAW and the record', async () => {
    const daw = dawWith(withFxRange(DAW_SETUPS.reaper, 'native'));
    show(MANY[0], daw);
    const box = await screen.findByRole('checkbox', { name: 'Bypass this effect' });
    await screen.findByRole('textbox', { name: 'Mode' });
    fireEvent.click(box);
    await waitFor(() => expect(log.effects.find((f) => f.id === 'fx1')?.bypassed).toBe(true));
    expect(bypasses).toEqual([true]);
    expect(shown.at(-1)?.find((f) => f.id === 'fx1')?.bypassed).toBe(true);
    // fx2 (20 to 30) and fx3 (100 to 104) are left: 14 s, 7%.
    expect(coverageOfEffects(shown.at(-1) ?? [], [], TOTAL).pct).toBeCloseTo(7);
    const [entry] = await journal.entries();
    expect(entry.label).toBe('Bypassed Podcast Voice');
    expect(await journal.undo(entry.id)).toMatchObject({ ok: true });
    expect(bypasses).toEqual([true, false]);
    expect(log.effects.find((f) => f.id === 'fx1')?.bypassed).toBe(false);
    expect(shown.at(-1)?.find((f) => f.id === 'fx1')?.bypassed).toBe(false);
  });

  it('an effect the DAW reports bypassed is recorded so, outside the history', async () => {
    bypassed = true;
    show(MANY[0], dawWith(withFxRange(DAW_SETUPS.reaper, 'native')));
    await waitFor(() => expect(log.effects.find((f) => f.id === 'fx1')?.bypassed).toBe(true));
    expect(shown.at(-1)?.find((f) => f.id === 'fx1')?.bypassed).toBe(true);
    expect(await journal.entries()).toEqual([]);
    expect(bypasses).toEqual([]);
  });

  it('turning an effect on is judged against the effects that are on: a bypassed one does not count', async () => {
    bypassed = true;
    const effects = MANY.map((f) => (f.id === 'fx2' || f.id === 'fx3' ? { ...f, bypassed: true } : f));
    show(effects[2], dawWith(withFxRange(DAW_SETUPS.reaper, 'native')), host({ effects }));
    const off = await screen.findByRole('checkbox', { name: 'Bypass this effect' });
    await waitFor(() => expect(off.getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(off);
    await waitFor(() => expect(bypasses).toEqual([false]));
    expect(within(screen.getByRole('region', { name: 'Effect' })).queryByRole('alert')).toBeNull();
  });

  it('a DAW without the commands keeps the controls off and says why', async () => {
    show(MANY[0], dawWith(DAW_SETUPS.builtin));
    await waitFor(() => expect(screen.getAllByText('Not available in REAPER.').length).toBe(3));
    for (const name of ['Settings', 'Preview', 'Compare']) expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('textbox', { name: 'Mode' })).toBeNull();
    expect(document.querySelector('[data-why]')?.textContent).toBeTruthy();
    expect(sets).toEqual([]);
    expect(bypasses).toEqual([]);
  });
});

describe('accessibility', () => {
  it('atlas-and-axe: the tab has no axe violations with effects, over the cap, and with none', async () => {
    for (const effects of [MANY, ONE, []]) {
      const view = render(withApi(<EffectsTab {...base({ effects, selected: effects.length ? ['p-2:0'] : [] })} />));
      const result = await axe.run(view.container, { rules: { 'color-contrast': { enabled: false } } });
      expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      view.unmount();
    }
  });
});
