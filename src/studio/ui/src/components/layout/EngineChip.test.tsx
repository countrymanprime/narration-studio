// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudacityLink } from '../../api/contracts/daw';
import { EngineChip } from './EngineChip';
import { TooltipProvider } from '../primitives/Tooltip';
import { EnginePanelProvider } from '../engine/EnginePanelContext';

afterEach(cleanup);

function renderChip(props: Partial<Parameters<typeof EngineChip>[0]> = {}, openEnginePanel: () => void = () => {}) {
  return render(
    <TooltipProvider>
      <EnginePanelProvider value={openEnginePanel}>
        <EngineChip daw="REAPER" dawFileLinked {...props} />
      </EnginePanelProvider>
    </TooltipProvider>,
  );
}

const link = (over: Partial<AudacityLink>): AudacityLink => ({
  hasProject: true,
  chosen: true,
  state: 'answering',
  message: 'Audacity is open and answering.',
  action: 'none',
  steps: [],
  installed: true,
  running: true,
  openProject: 'linked',
  linked: true,
  linkedFile: 'Book One.aup3',
  heardSecondsAgo: 0,
  ...over,
});

// The chip says which recorder the project is connected to, by the name the DAW capabilities give; whether it is running is in the
// tooltip (the research mock's top bar). A click still opens the engine panel, which holds the link and relink action.
describe('EngineChip label', () => {
  it.each([
    ['REAPER', 'REAPER'],
    ['Audacity', 'Audacity'],
    ['none', 'Built-in'],
  ] as const)('shows %s as "%s"', (daw, label) => {
    // An Audacity project is worded from the Audacity link (answering, linked), never from REAPER's heartbeat.
    renderChip({ daw, dawReachable: true, dawProjectMatches: true, audacity: daw === 'Audacity' ? link({}) : undefined });
    expect(screen.getByText(label)).toBeTruthy();
  });

  it('names no DAW before the capabilities have answered', () => {
    renderChip({ daw: undefined });
    expect(screen.queryByText(/REAPER|Audacity|Built-in/)).toBeNull();
  });
});

// A state that needs the narrator says so in words, not by the dot's colour alone, and a word stays below `md` where the DAW's
// name hides (alignment audit R3SL-2, R3PR1-9, XSL-12).
describe('EngineChip state words', () => {
  it.each([
    ['linked', 'REAPER', { dawReachable: true, dawProjectMatches: true }],
    ['not linked', 'REAPER: Not linked', { dawFileLinked: false }],
    ['not running', 'REAPER: Not running', { dawReachable: false }],
    ['a different project open', 'REAPER: Other project', { dawReachable: true, dawProjectMatches: false }],
  ] as const)('draws the %s state as "%s"', (_state, text, props) => {
    renderChip(props);
    expect(screen.getByRole('button').textContent).toBe(text);
  });

  it('keeps the state word on show below md, hiding only the DAW name before it', () => {
    renderChip({ dawReachable: true, dawProjectMatches: false });
    const button = screen.getByRole('button');
    expect(button.querySelector('.max-md\\:hidden')?.textContent).toBe('REAPER: ');
    expect(button.getAttribute('aria-label')).toMatch(/^REAPER: Other project\. /);
  });

  it('hides nothing of a linked chip or the built-in one below md', () => {
    renderChip({ dawReachable: true, dawProjectMatches: true });
    expect(screen.getByRole('button').querySelector('.max-md\\:hidden')).toBeNull();
    cleanup();
    renderChip({ daw: 'none' });
    expect(screen.getByRole('button').querySelector('.max-md\\:hidden')).toBeNull();
  });

  it('says a state that is also the tooltip once in the name', () => {
    renderChip({ dawReachable: false });
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('REAPER: Not running');
  });
});

describe('EngineChip tooltips', () => {
  it('says "Linked" for a reachable DAW whose open project is the linked one', () => {
    renderChip({ dawReachable: true, dawProjectMatches: true });
    expect(screen.getByRole('button').getAttribute('aria-label')).toContain('Linked');
  });

  it('adds the chapter the DAW is following when it is known', () => {
    renderChip({ dawReachable: true, dawProjectMatches: true, followingChapter: 'Chapter 7' });
    expect(screen.getByRole('button').getAttribute('aria-label')).toContain('Linked · following Chapter 7');
  });

  it('says "Not running" for a DAW that is not reachable', () => {
    renderChip({ dawReachable: false });
    expect(screen.getByRole('button').getAttribute('aria-label')).toContain('Not running');
  });

  it('says the wrong project is open when the DAW is reachable with a different one', () => {
    renderChip({ dawReachable: true, dawProjectMatches: false });
    expect(screen.getByRole('button').getAttribute('aria-label')).toContain('different project');
  });

  it('points to the engine panel when no project is linked', () => {
    renderChip({ dawFileLinked: false });
    expect(screen.getByRole('button').getAttribute('aria-label')).toContain('No project file is linked');
  });

  it('says recording happens in the app for the built-in recorder', () => {
    renderChip({ daw: 'none' });
    expect(screen.getByLabelText(/Recording happens in the app/)).toBeTruthy();
  });
});

describe('EngineChip click', () => {
  it('opens the engine panel, and stays pressable while a link runs, marked busy', () => {
    const onOpenEnginePanel = vi.fn();
    renderChip({ linkingDawFile: true }, onOpenEnginePanel);
    const chip = screen.getByRole('button');
    expect(chip.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(chip);
    expect(onOpenEnginePanel).toHaveBeenCalledTimes(1);
  });
});

// UI-only until native recording chooses it, so it carries no link action.
describe('EngineChip built-in recorder', () => {
  it('opens Recording settings, not the engine panel, however the project is linked', () => {
    const openPanel = vi.fn();
    const openSettings = vi.fn();
    render(
      <TooltipProvider>
        <EnginePanelProvider value={openPanel} openRecordingSettings={openSettings}>
          <EngineChip engine="builtin" dawFileLinked dawReachable dawProjectMatches={false} />
        </EnginePanelProvider>
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(openPanel).not.toHaveBeenCalled();
    expect(screen.getByText('Built-in')).toBeTruthy();
    expect(screen.queryByText(/REAPER/)).toBeNull();
  });
});

// An Audacity project has no .rpp and no REAPER heartbeat: its chip is worded from the Audacity link state.
describe('EngineChip for Audacity', () => {
  const label = (over: Partial<AudacityLink>) => {
    cleanup();
    renderChip({ daw: 'Audacity', dawFileLinked: false, audacity: link(over) });
    return screen.getByRole('button').getAttribute('aria-label');
  };

  it('says Linked for an answering Audacity whose open project carries the link', () => {
    expect(label({})).toContain('Linked');
  });

  it('asks to link the open project when Audacity answers with an unlabelled one', () => {
    expect(label({ openProject: 'unlabelled', linked: false })).toContain('Link the open project');
  });

  it('warns when a different project is open', () => {
    expect(label({ openProject: 'other' })).toContain('A different project is open');
  });

  it.each([
    ['not_running', 'Not running'],
    ['module_off', 'Scripting is off'],
    ['needs_restart', 'Needs a restart'],
    ['dialog', 'May be waiting on a dialog'],
    ['audacity4', "Audacity 4 can't be linked"],
    ['no_project', 'No project open'],
    ['not_installed', 'Not found'],
  ] as const)('names %s as "%s" and points to the engine panel', (state, title) => {
    const text = label({ state, openProject: 'unknown', running: false });
    expect(text).toContain(title);
    expect(text).toContain('The panel has the steps.');
  });

  it("keeps REAPER's words for REAPER", () => {
    cleanup();
    renderChip({ daw: 'REAPER', dawFileLinked: true, dawReachable: true, dawProjectMatches: true, audacity: link({ chosen: true, state: 'not_running' }) });
    expect(screen.getByRole('button').getAttribute('aria-label')).toContain('Linked');
  });

  // The project records with Audacity but the host has not said how Audacity is doing (the choice was just made, the read is on its way, or the
  // link says the project is not on Audacity yet): the chip words its own tool as not running, never REAPER's link and heartbeat under Audacity's name.
  it.each([
    ['an Audacity link that is not chosen yet', link({ chosen: false, state: 'not_running' }), true],
    ['no Audacity link read yet', undefined, true],
    // The REAPER facts that stand in say "no project file is linked": the whole name is still the waiting state's, with no REAPER sentence after it.
    ['no Audacity link read yet, REAPER not linked', undefined, false],
  ])("an Audacity chip never shows REAPER's facts: %s", (_name, audacity, reaperLinked) => {
    cleanup();
    renderChip({ daw: 'Audacity', dawFileLinked: reaperLinked, dawReachable: reaperLinked, dawProjectMatches: reaperLinked, audacity });
    const chip = screen.getByRole('button');
    expect(chip.getAttribute('aria-label')).toBe('Audacity: Not running');
    expect(chip.getAttribute('style') ?? '').not.toContain('ok-soft');
  });

  // The word and the tooltip come from one status of the link: an open project that is not known to be the linked one is "not linked" in both.
  it.each([
    [
      'an open project not known to be the linked one',
      { linked: true, openProject: 'unlabelled' as const },
      'Audacity: Not linked. Audacity is answering. Link the open project.',
    ],
    [
      'another project open',
      { linked: true, openProject: 'other' as const },
      'Audacity: Other project. A different project is open than the one linked here. Link the open project, or switch to the linked file.',
    ],
    ['no project linked', { linked: false, openProject: 'unlabelled' as const }, 'Audacity: Not linked. Audacity is answering. Link the open project.'],
  ])('an Audacity chip with %s: its tooltip agrees with its word', (_name, facts, label) => {
    cleanup();
    renderChip({ daw: 'Audacity', dawFileLinked: true, audacity: link({ state: 'answering', ...facts }) });
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe(label);
  });

  it('a REAPER chip whose facts are still the previous tool’s words none of them, though they say linked and answering', () => {
    cleanup();
    renderChip({ daw: 'REAPER', dawFileLinked: true, dawReachable: true, dawProjectMatches: true, dawFactsKnown: false });
    const chip = screen.getByRole('button');
    expect(chip.getAttribute('aria-label')).toBe('REAPER: Not running');
    expect(chip.getAttribute('style') ?? '').not.toContain('ok-soft');
  });
});
