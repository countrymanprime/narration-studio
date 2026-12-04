// @vitest-environment jsdom
// The header chip names the tool the project records with, words that tool's own state, and agrees with the Booth, Settings and the engine
// panel it opens (#3382 item d): the choice is read again when "Record with" changes, when the capability report changes and when another
// project is attached, and an Audacity project never shows REAPER's link or heartbeat under Audacity's name.
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { ApiProvider } from './api/ApiContext';
import type { AudacityLink, DawCapabilities, DawChoice } from './api/contracts/daw';
import { createMockApi } from './api/mockApi';
import { engineChanged } from './components/settings/data/engineSignal';
import { CommandRouter } from './input/router';
import { overlay } from './overlay/overlayService';
import { ThemeProvider } from './theme/ThemeContext';

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  document.title = '';
  for (const toast of overlay.getSnapshot().toasts) overlay.dismissToast(toast.id);
});
afterEach(cleanup);
configure({ asyncUtilTimeout: 12_000 });
// Each case mounts the whole app and some wait out an injected delay, so a loaded parallel run needs more than the 15 s default; no assertion is relaxed.
vi.setConfig({ testTimeout: 60_000 });

function mount(overrides: Parameters<typeof createMockApi>[0] = {}, initial: Parameters<typeof createMockApi>[1] = {}) {
  const api = createMockApi(overrides, initial);
  render(
    <ThemeProvider>
      <ApiProvider api={api}>
        <CommandRouter>
          <App />
        </CommandRouter>
      </ApiProvider>
    </ThemeProvider>,
  );
  return api;
}

/** The header's engine chip: the one button whose name starts with a tool's name. */
const chip = (name: RegExp) => screen.findByRole('button', { name });
const production = () => screen.findByRole('heading', { level: 1, name: 'Production' });
/** The chip's tone is its inline fill: the green one is the "linked" tone, so a chip that is not linked must not carry it. */
const isLinkedTone = (button: HTMLElement) => (button.getAttribute('style') ?? '').includes('ok-soft');

/** A promise the test settles by hand, so no case waits out a real delay. */
function deferred() {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => (release = resolve));
  return { promise, release };
}

/** A `dawChoice` read whose tool and project are what the test says they are now. */
function choosing(base: ReturnType<typeof createMockApi>, now: { daw: string; hasProject?: boolean }) {
  return async (): Promise<DawChoice> => ({ ...(await base.dawChoice()), daw: now.daw as DawChoice['daw'], hasProject: now.hasProject ?? true });
}

describe('the header chip follows the tool the project records with', () => {
  it('names the tool, its state and its tone at once when "Record with" changes, both ways, and the panel it opens agrees', async () => {
    const api = mount({}, { daw: { daw: 'REAPER' } });
    await production();
    const reaper = await chip(/^REAPER/);
    const reaperStyle = reaper.getAttribute('style');
    expect(isLinkedTone(reaper)).toBe(true);

    await act(async () => {
      engineChanged(await api.dawChoose('Audacity'));
    });
    // Audacity has not answered: the name, the state word and the tone are Audacity's own, never REAPER's green "linked".
    const audacity = await chip(/^Audacity: Not running/);
    expect(isLinkedTone(audacity)).toBe(false);
    expect(screen.queryByRole('button', { name: /^REAPER/ })).toBeNull();
    // The panel the chip opens is Audacity's: its card is there, and REAPER's tools are not.
    fireEvent.click(audacity);
    expect(await screen.findByLabelText('Audacity connection')).toBeTruthy();
    expect(screen.queryByText('REAPER tools')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close the engine panel' }));

    await act(async () => {
      engineChanged(await api.dawChoose('REAPER'));
    });
    const back = await chip(/^REAPER/);
    expect(back.getAttribute('style')).toBe(reaperStyle);
    expect(screen.queryByRole('button', { name: /^Audacity/ })).toBeNull();
  });

  it('says Built-in once the project records in the app', async () => {
    const api = mount({}, { daw: { daw: 'REAPER' } });
    await production();
    await chip(/^REAPER/);
    await act(async () => {
      engineChanged(await api.dawChoose('Built-in'));
    });
    expect(await chip(/^Built-in/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^REAPER/ })).toBeNull();
  });

  it('follows a project switch through the picker without a reload, in both directions', async () => {
    const base = createMockApi({}, { daw: { daw: 'REAPER' } });
    const now = { daw: 'REAPER' };
    const api = mount({ dawChoice: choosing(base, now) }, { daw: { daw: 'REAPER' } });
    await production();
    await chip(/^REAPER/);

    now.daw = 'Audacity';
    await act(async () => {
      await api.switchProject('C:/Projects/Other', 'Other');
    });
    expect(await chip(/^Audacity: Not running/)).toBeTruthy();

    now.daw = 'REAPER';
    await act(async () => {
      await api.switchProject('C:/Projects/Third', 'Third');
    });
    expect(await chip(/^REAPER/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Audacity/ })).toBeNull();
  });

  it('a slow link read of the tool before never overwrites a newer one: Audacity chosen again stays linked (N1)', async () => {
    const real = createMockApi(
      {},
      { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', running: true, pipe: 'answering', openProject: 'linked', linkedFile: 'Book One.aup3' } },
    );
    const ref: { api?: ReturnType<typeof createMockApi> } = {};
    const slow = deferred();
    const slowStarted = deferred();
    const slowReturned = deferred();
    const api = mount(
      {
        // The read taken while the project records with REAPER answers late with that tool's state; the one taken after Audacity is chosen again is at once.
        audacityLink: async () => {
          const link = await real.audacityLink();
          if (ref.api && (await ref.api.dawChoice()).daw === 'REAPER') {
            slowStarted.release();
            await slow.promise;
            queueMicrotask(() => slowReturned.release());
            return { ...link, chosen: false, linked: false, state: 'not_running' as const, openProject: 'unlabelled' as const };
          }
          return link;
        },
      },
      { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', running: true, pipe: 'answering', openProject: 'linked', linkedFile: 'Book One.aup3' } },
    );
    ref.api = api;
    await production();
    await chip(/^Audacity: Linked/);
    await act(async () => {
      engineChanged(await api.dawChoose('REAPER'));
    });
    await act(async () => {
      engineChanged(await api.dawChoose('Audacity'));
    });
    await chip(/^Audacity: Linked/);
    // The slow read of the project before answers now, after the newer one: the chip is still Audacity's linked state.
    await slowStarted.promise;
    await act(async () => {
      slow.release();
      await slowReturned.promise;
      // The reader's own continuation runs in the next microtasks.
      for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    });
    expect(await chip(/^Audacity: Linked/)).toBeTruthy();
  });

  it("an Audacity project whose link read fails is still Audacity's: the chip opens Audacity's panel, never REAPER's (N2)", async () => {
    mount(
      {
        audacityLink: async () => {
          throw new Error('Audacity did not answer');
        },
      },
      { daw: { daw: 'Audacity' } },
    );
    await production();
    fireEvent.click(await chip(/^Audacity/));
    const panel = await screen.findByRole('dialog', { name: 'Audio engine' });
    // Audacity's card says it could not read how Audacity is doing; REAPER's project section and tools are not there.
    expect(await screen.findByText(/How Audacity is doing could not be read/)).toBeTruthy();
    expect(panel.textContent).not.toMatch(/REAPER tools|\.rpp/);
  });

  it('switching an Audacity project to REAPER: until the bootstrap re-read answers the chip never reads "REAPER: Linked" (N3)', async () => {
    const seed = {
      daw: { daw: 'Audacity' as const },
      audacityLink: { module: 'on' as const, running: true, pipe: 'answering' as const, openProject: 'linked' as const, linkedFile: 'Book One.aup3' },
    };
    const base = createMockApi({}, seed);
    let slow = false;
    const gate = deferred();
    const api = mount(
      {
        bootstrap: async () => {
          if (slow) await gate.promise;
          return base.bootstrap();
        },
      },
      seed,
    );
    await production();
    await chip(/^Audacity: Linked/);
    slow = true;
    await act(async () => {
      engineChanged(await api.dawChoose('REAPER'));
    });
    // The facts are still Audacity's until the read answers: REAPER's name is not worded with them.
    const reaper = await chip(/^REAPER/);
    expect(reaper.getAttribute('aria-label')).not.toMatch(/Linked/);
    expect(isLinkedTone(reaper)).toBe(false);
    const waiting = reaper.getAttribute('aria-label');
    // And when the read lands, the chip goes on from the facts that read brought, not the waiting words (a later successful read restores it).
    await act(async () => {
      gate.release();
      for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByRole('button', { name: /^REAPER/ }).getAttribute('aria-label')).not.toBe(waiting));
  });

  it('switching an Audacity project to REAPER: when the bootstrap re-read fails the chip still never reads "REAPER: Linked" (N3)', async () => {
    const seed = {
      daw: { daw: 'Audacity' as const },
      audacityLink: { module: 'on' as const, running: true, pipe: 'answering' as const, openProject: 'linked' as const, linkedFile: 'Book One.aup3' },
    };
    const base = createMockApi({}, seed);
    let failing = false;
    let failedReads = 0;
    const api = mount(
      {
        bootstrap: async () => {
          if (failing) {
            failedReads += 1;
            throw new Error('bootstrap failed');
          }
          return base.bootstrap();
        },
      },
      seed,
    );
    await production();
    await chip(/^Audacity: Linked/);
    failing = true;
    await act(async () => {
      engineChanged(await api.dawChoose('REAPER'));
    });
    await waitFor(() => expect(failedReads).toBeGreaterThan(0));
    const reaper = await chip(/^REAPER/);
    expect(reaper.getAttribute('aria-label')).toMatch(/Not running/);
    expect(isLinkedTone(reaper)).toBe(false);
  });

  it("no choice read has succeeded and the Audacity link says chosen: the chip, the panel it opens and the dialog all call the project Audacity's (B1)", async () => {
    const seed = {
      daw: { daw: 'Audacity' as const },
      audacityLink: { module: 'on' as const, running: true, pipe: 'answering' as const, openProject: 'linked' as const, linkedFile: 'Book One.aup3' },
    };
    mount(
      {
        dawChoice: async () => {
          throw new Error('no answer');
        },
        // The capability report names REAPER until Audacity answers; the link, read from the project's kind, says it is Audacity's.
        dawCapabilities: async () => ({ ...(await createMockApi({}, { daw: { daw: 'REAPER' } }).dawCapabilities()) }),
      },
      seed,
    );
    await production();
    const audacity = await chip(/^Audacity/);
    expect(screen.queryByRole('button', { name: /^REAPER/ })).toBeNull();
    fireEvent.click(audacity);
    expect(await screen.findByLabelText('Audacity connection')).toBeTruthy();
  });

  it.each([
    ['failing', async () => Promise.reject(new Error('bootstrap failed'))],
    ['never answering', () => new Promise<never>(() => {})],
  ])(
    "Audacity → REAPER with the bootstrap read %s: the chip shows REAPER's live state, never a lasting Not running that Settings contradicts (N8)",
    async (_name, stall) => {
      const seed = {
        daw: { daw: 'Audacity' as const },
        audacityLink: { module: 'on' as const, running: true, pipe: 'answering' as const, openProject: 'linked' as const, linkedFile: 'Book One.aup3' },
      };
      const base = createMockApi({}, seed);
      const reaper: { now: DawChoice | undefined } = { now: undefined };
      let stalled = false;
      let stalledReads = 0;
      const api = mount(
        {
          bootstrap: async () => {
            if (!stalled) return base.bootstrap();
            stalledReads += 1;
            return stall();
          },
          // REAPER is open and answering with the linked project: the same choice Settings' pill is made from.
          dawChoice: async () => reaper.now ?? base.dawChoice(),
        },
        seed,
      );
      await production();
      await chip(/^Audacity: Linked/);
      stalled = true;
      reaper.now = {
        ...(await base.dawChoice()),
        daw: 'REAPER',
        chosen: 'REAPER',
        state: 'connected',
        reachable: true,
        hasProject: true,
        linkedFile: 'Alice.rpp',
      };
      await act(async () => {
        engineChanged(await api.dawChoose('REAPER'));
      });
      await waitFor(() => expect(stalledReads).toBeGreaterThan(0));
      const label = (await chip(/^REAPER/)).getAttribute('aria-label') ?? '';
      expect(label).not.toMatch(/Not running|Not linked/);
    },
  );

  it.each([
    ['no linked file', { linkedFile: null, reachable: false, state: 'not_linked' as const }, /Not linked/],
    ['reachable but not the linked project', { linkedFile: 'Alice.rpp', reachable: true, state: 'linked' as const }, /Other project/],
    ['linked and not running', { linkedFile: 'Alice.rpp', reachable: false, state: 'linked' as const }, /Not running/],
  ])('Audacity → REAPER with the bootstrap never answering: a choice with %s words the chip as Settings does (N8)', async (_name, facts, expected) => {
    const seed = {
      daw: { daw: 'Audacity' as const },
      audacityLink: { module: 'on' as const, running: true, pipe: 'answering' as const, openProject: 'linked' as const, linkedFile: 'Book One.aup3' },
    };
    const base = createMockApi({}, seed);
    const reaper: { now: DawChoice | undefined } = { now: undefined };
    let stalled = false;
    let stalledReads = 0;
    const api = mount(
      {
        bootstrap: async () => {
          if (!stalled) return base.bootstrap();
          stalledReads += 1;
          return new Promise<never>(() => {});
        },
        dawChoice: async () => reaper.now ?? base.dawChoice(),
      },
      seed,
    );
    await production();
    await chip(/^Audacity: Linked/);
    stalled = true;
    reaper.now = { ...(await base.dawChoice()), daw: 'REAPER', chosen: 'REAPER', hasProject: true, ...facts };
    await act(async () => {
      engineChanged(await api.dawChoose('REAPER'));
    });
    await waitFor(() => expect(stalledReads).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getByRole('button', { name: /^REAPER/ }).getAttribute('aria-label')).toMatch(expected));
  });

  it('a later successful bootstrap read restores the chip after a failed one (N8)', async () => {
    const seed = {
      daw: { daw: 'Audacity' as const },
      audacityLink: { module: 'on' as const, running: true, pipe: 'answering' as const, openProject: 'linked' as const, linkedFile: 'Book One.aup3' },
    };
    const base = createMockApi({}, seed);
    let failing = false;
    let failedReads = 0;
    const api = mount(
      {
        bootstrap: async () => {
          if (failing) {
            failedReads += 1;
            throw new Error('bootstrap failed');
          }
          return { ...(await base.bootstrap()), dawFileLinked: true, dawReachable: true, dawProjectMatches: true };
        },
      },
      seed,
    );
    await production();
    await chip(/^Audacity: Linked/);
    failing = true;
    await act(async () => {
      engineChanged(await api.dawChoose('REAPER'));
    });
    await waitFor(() => expect(failedReads).toBeGreaterThan(0));
    // The next read answers (a focus, a Check again): the chip is REAPER's own live state again.
    failing = false;
    await act(async () => {
      engineChanged();
    });
    await waitFor(() => expect(isLinkedTone(screen.getByRole('button', { name: /^REAPER/ }))).toBe(true));
  });

  it("the Booth's setup chip names the header chip's tool when no choice read has succeeded (N13)", async () => {
    mount(
      {
        dawChoice: async () => {
          throw new Error('no answer');
        },
        dawCapabilities: async () => ({ ...(await createMockApi({}, { daw: { daw: 'REAPER' } }).dawCapabilities()) }),
      },
      { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', running: true, pipe: 'answering', openProject: 'linked', linkedFile: 'Book One.aup3' } },
    );
    await production();
    await chip(/^Audacity/);
    await act(async () => {
      window.history.pushState(null, '', '/booth');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByRole('button', { name: /^Recording setup: Audacity/ })).toBeTruthy();
  });

  it('the chapter-sync dialog words the project by its tool while the link read is failing (A5)', async () => {
    mount(
      {
        audacityLink: async () => {
          throw new Error('Audacity did not answer');
        },
      },
      { daw: { daw: 'Audacity' }, chapterSync: 'ask' },
    );
    expect(await screen.findByText(/to its Audacity track by name/, undefined, { timeout: 12_000 })).toBeTruthy();
  });

  it('a project file linked through the app’s shared link action moves the one holder: the connect dialog goes from Link to Start though the next reads fail (M37)', async () => {
    const seed = { daw: { daw: 'REAPER' as const, connected: false }, dawChoice: { linkedFile: null, foundFiles: ['Alice.rpp'] } };
    const base = createMockApi({}, seed);
    let failing = false;
    mount(
      {
        dawChoice: async () => {
          if (failing) throw new Error('no answer');
          return { ...(await base.dawChoice()), daw: 'REAPER' as const, hasProject: true, state: 'not_linked' as const, linkedFile: null, reachable: false };
        },
        linkDawFile: async () => ({ selected: true, linked: true, message: '', path: 'C:\\Projects\\Alice\\Elsewhere.rpp' }),
      },
      seed,
    );
    const link = await screen.findByRole('button', { name: 'Link project file…' }, { timeout: 12_000 });
    failing = true;
    fireEvent.click(link);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Link project file…' })).toBeNull(), { timeout: 12_000 });
    expect(await screen.findByRole('button', { name: /^Start REAPER/ })).toBeTruthy();
    // The file the host linked is held by its base name (the host answers a Windows path), not guessed from the files found.
    const dialog = screen.queryByRole('dialog');
    if (dialog) fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await act(async () => {
      window.history.pushState(null, '', '/settings');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    fireEvent.click(within(await screen.findByRole('navigation', { name: 'Settings categories' })).getByRole('button', { name: /^Recording & DAW/ }));
    expect(await screen.findByText(/Linked to Elsewhere\.rpp\./)).toBeTruthy();
  });

  async function boothLabel() {
    await act(async () => {
      window.history.pushState(null, '', '/booth');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    return (await screen.findByRole('button', { name: /^Recording setup:/ })).getAttribute('aria-label');
  }

  it("the Booth's setup chip takes its state from the capability report when the re-read of the choice fails, and keeps the tool's name", async () => {
    const base = createMockApi({}, { daw: { daw: 'REAPER' } });
    // The held choice says connected; the capability report, which is about the same tool, says it is not answering.
    const notAnswering = await createMockApi({}, { daw: { daw: 'REAPER', connected: true, reachable: false } }).dawCapabilities();
    let failing = false;
    mount(
      {
        dawCapabilities: async () => notAnswering,
        dawChoice: async () => {
          if (failing) throw new Error('no answer');
          return { ...(await base.dawChoice()), daw: 'REAPER' as const, hasProject: true, state: 'connected' as const, reachable: true };
        },
      },
      { daw: { daw: 'REAPER' } },
    );
    await production();
    await boothLabel();
    const chipStyle = () => screen.getByRole('button', { name: /^Recording setup:/ }).getAttribute('style') ?? '';
    await waitFor(() => expect(chipStyle()).toContain('ok-soft'));
    failing = true;
    await act(async () => {
      engineChanged();
    });
    // The name stays; the state is the report's now, not the held "connected".
    await waitFor(() => expect(chipStyle()).not.toContain('ok-soft'));
    expect(screen.getByRole('button', { name: /^Recording setup: REAPER/ })).toBeTruthy();
  });

  it("a held choice for another tool than the report's stays after a failed re-read: a Built-in project is not worded as REAPER (BOOTH3)", async () => {
    const base = createMockApi({}, { daw: { daw: 'REAPER' } });
    const notAnswering = await createMockApi({}, { daw: { daw: 'REAPER', connected: true, reachable: false } }).dawCapabilities();
    let failing = false;
    let failedReads = 0;
    mount(
      {
        dawCapabilities: async () => notAnswering,
        dawChoice: async () => {
          if (failing) {
            failedReads += 1;
            throw new Error('no answer');
          }
          return { ...(await base.dawChoice()), daw: 'Built-in' as const, hasProject: true, state: 'app' as const, reachable: true };
        },
      },
      { daw: { daw: 'REAPER' } },
    );
    await production();
    await boothLabel();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Recording setup:/ }).getAttribute('aria-label')).not.toMatch(/REAPER/));
    const chipNow = () => screen.getByRole('button', { name: /^Recording setup:/ });
    // The app's own recorder is a neutral chip; the report, about another tool and not answering, would make it a warning.
    const styleBefore = chipNow().getAttribute('style');
    failing = true;
    await act(async () => {
      engineChanged();
    });
    await waitFor(() => expect(failedReads).toBeGreaterThan(0));
    await act(async () => {});
    expect(chipNow().getAttribute('aria-label')).not.toMatch(/REAPER/);
    expect(chipNow().getAttribute('style')).toBe(styleBefore);
  });

  it("an Audacity project whose choice re-read fails after a capability change: the Booth's setup chip keeps Audacity's state (not running) and agrees with the header chip (P1)", async () => {
    const base = createMockApi({}, { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', linkedFile: 'Book One.aup3' } });
    const reaperReport = await createMockApi({}, { daw: { daw: 'REAPER' } }).dawCapabilities();
    let failing = false;
    mount(
      {
        // The report is REAPER's and says it is answering; Audacity is the project's tool and is not running.
        dawCapabilities: async () => reaperReport,
        dawChoice: async () => {
          if (failing) throw new Error('no answer');
          return base.dawChoice();
        },
      },
      { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', linkedFile: 'Book One.aup3' } },
    );
    await production();
    await chip(/^Audacity: Not running/);
    failing = true;
    await act(async () => {
      engineChanged();
    });
    const label = await boothLabel();
    expect(label).toMatch(/^Recording setup: Audacity/);
    expect(label).toMatch(/not running/i);
  });

  it.each([
    ['rejects', () => Promise.reject(new Error('no answer'))],
    ['never settles', () => new Promise<never>(() => {})],
  ])(
    "the choice read %s, the report is REAPER's and the Audacity link says answering and linked: the Booth words Audacity by the link, with no 'not running' (P4)",
    async (_name, choiceRead) => {
      const seed = {
        daw: { daw: 'Audacity' as const },
        audacityLink: { module: 'on' as const, running: true, pipe: 'answering' as const, openProject: 'linked' as const, linkedFile: 'Book One.aup3' },
      };
      const reaperReport = await createMockApi({}, { daw: { daw: 'REAPER' } }).dawCapabilities();
      mount({ dawCapabilities: async () => reaperReport, dawChoice: choiceRead }, seed);
      await production();
      await chip(/^Audacity: Linked/);
      const label = await boothLabel();
      expect(label).toMatch(/^Recording setup: Audacity$/);
      fireEvent.focus(screen.getByRole('button', { name: /^Recording setup:/ }));
      expect(document.body.textContent).not.toMatch(/Audacity is not answering/);
    },
  );

  it.each(
    (['rejects', 'never settles'] as const).flatMap((read) =>
      [
        ['not running', { state: 'not_running', linked: true, openProject: 'unknown' }, /Not running/, /, not running$/],
        ['answering, linked and open', { state: 'answering', linked: true, openProject: 'linked' }, /^Audacity: Linked/, /^Recording setup: Audacity$/],
        ['answering, not linked', { state: 'answering', linked: false, openProject: 'unlabelled' }, /Not linked/, /, not linked$/],
        ['answering, another project open', { state: 'answering', linked: true, openProject: 'other' }, /Other project/, /, other project$/],
      ].map(([name, facts, header, booth]) => [read, name, facts, header, booth] as const),
    ),
  )(
    'the choice read %s, the report is REAPER’s: the Booth chip words Audacity (%s) as the header chip does (P6)',
    async (read, _name, facts, header, booth) => {
      const seed = {
        daw: { daw: 'Audacity' as const },
        audacityLink: { module: 'on' as const, running: true, pipe: 'answering' as const, openProject: 'linked' as const, linkedFile: 'Book One.aup3' },
      };
      const real = createMockApi({}, seed);
      const reaperReport = await createMockApi({}, { daw: { daw: 'REAPER' } }).dawCapabilities();
      mount(
        {
          dawCapabilities: async () => reaperReport,
          dawChoice: () => (read === 'rejects' ? Promise.reject(new Error('no answer')) : new Promise<never>(() => {})),
          audacityLink: async () => ({ ...(await real.audacityLink()), chosen: true, ...(facts as Partial<AudacityLink>) }),
        },
        seed,
      );
      await production();
      await waitFor(() => expect(screen.getByRole('button', { name: /^Audacity/ }).getAttribute('aria-label')).toMatch(header as RegExp));
      const label = await boothLabel();
      expect(label).toMatch(booth as RegExp);
      // Green only when linked, as in the header.
      const green = isLinkedTone(screen.getByRole('button', { name: /^Recording setup:/ }));
      expect(green).toBe(
        (facts as { state: string; linked: boolean; openProject: string }).openProject === 'linked' && (facts as { state: string }).state === 'answering',
      );
    },
  );

  it.each(
    (['rejects', 'hangs', 'says connected'] as const).flatMap((read) =>
      [
        ['not linked', { state: 'answering', linked: false, openProject: 'unlabelled' }, /, not linked$/],
        ['another project open', { state: 'answering', linked: true, openProject: 'other' }, /, other project$/],
      ].map(([name, facts, booth]) => [read, name, facts, booth] as const),
    ),
  )(
    'the report is Audacity’s and answering, the choice read %s: the Booth words an Audacity project (%s) by its link, as the header does, never green (P6b)',
    async (read, _name, facts, booth) => {
      const seed = {
        daw: { daw: 'Audacity' as const, connected: true, reachable: true },
        audacityLink: { module: 'on' as const, running: true, pipe: 'answering' as const, openProject: 'linked' as const, linkedFile: 'Book One.aup3' },
      };
      const real = createMockApi({}, seed);
      mount(
        {
          dawChoice: async () => {
            if (read === 'rejects') throw new Error('no answer');
            if (read === 'hangs') return new Promise<never>(() => {});
            return { ...(await real.dawChoice()), daw: 'Audacity' as const, hasProject: true, state: 'connected' as const, reachable: true };
          },
          audacityLink: async () => ({ ...(await real.audacityLink()), chosen: true, ...(facts as Partial<AudacityLink>) }),
        },
        seed,
      );
      await production();
      await chip(/^Audacity/);
      const label = await boothLabel();
      await waitFor(() => expect(screen.getByRole('button', { name: /^Recording setup:/ }).getAttribute('aria-label')).toMatch(booth as RegExp));
      expect(isLinkedTone(screen.getByRole('button', { name: /^Recording setup:/ }))).toBe(false);
      expect(label).toMatch(/^Recording setup: Audacity/);
    },
  );

  it.each([
    ['rejects', () => Promise.reject(new Error('Audacity did not answer'))],
    ['never settles', () => new Promise<never>(() => {})],
  ])('the Audacity link read %s: the Booth words the state the header words, not running (R1)', async (_name, linkRead) => {
    mount({ audacityLink: linkRead }, { daw: { daw: 'Audacity' } });
    await production();
    await chip(/^Audacity: Not running/);
    expect(await boothLabel()).toBe('Recording setup: Audacity, not running');
  });

  it('no choice read has succeeded and the Audacity link answered once: opening the Booth names Audacity from its first frame even when the next link read is slow (P2)', async () => {
    const real = createMockApi(
      {},
      { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', running: true, pipe: 'answering', openProject: 'linked', linkedFile: 'Book One.aup3' } },
    );
    const reaperReport = await createMockApi({}, { daw: { daw: 'REAPER' } }).dawCapabilities();
    let reads = 0;
    mount(
      {
        dawCapabilities: async () => reaperReport,
        dawChoice: async () => {
          throw new Error('no answer');
        },
        audacityLink: () => {
          reads += 1;
          // The first read answers; every later one is slow, as the host's can be.
          return reads === 1 ? real.audacityLink() : new Promise(() => {});
        },
      },
      { daw: { daw: 'Audacity' } },
    );
    await production();
    await chip(/^Audacity: Linked/);
    const readsBefore = reads;
    // Both chips say the same: Audacity, linked (the Booth's words are the name alone and the green of a linked project).
    expect(await boothLabel()).toMatch(/^Recording setup: Audacity$/);
    expect(isLinkedTone(screen.getByRole('button', { name: /^Recording setup:/ }))).toBe(true);
    // The Booth started no reader of the link of its own.
    expect(reads).toBe(readsBefore);
  });

  it('the header and the Booth name the same tool after a later choice read fails: the answer is held once (N4)', async () => {
    const base = createMockApi({}, { daw: { daw: 'Audacity' } });
    let failing = false;
    mount(
      {
        dawChoice: async () => {
          if (failing) throw new Error('no answer');
          return base.dawChoice();
        },
      },
      { daw: { daw: 'REAPER' } },
    );
    await production();
    await chip(/^Audacity/);
    failing = true;
    // The Booth mounts now; a read of its own would fail and word the capability report's tool (REAPER).
    await act(async () => {
      window.history.pushState(null, '', '/booth');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByRole('button', { name: /^Recording setup: Audacity/ })).toBeTruthy();
  });

  it('names an Audacity project that is attached after the app started with none read', async () => {
    const base = createMockApi({}, { daw: { daw: 'REAPER' } });
    const now = { daw: 'Audacity', hasProject: false };
    const api = mount({ dawChoice: choosing(base, now) }, { daw: { daw: 'REAPER' } });
    await production();
    // No project read yet: the capability report's tool stands in.
    await chip(/^REAPER/);
    now.hasProject = true;
    await act(async () => {
      await api.switchProject('C:/Projects/Other', 'Other');
    });
    expect(await chip(/^Audacity: Not running/)).toBeTruthy();
  });

  it('keeps the answer it has when a later read fails, and uses the capability report only until a read has succeeded', async () => {
    const base = createMockApi({}, { daw: { daw: 'Audacity' } });
    let failing = true;
    mount(
      {
        dawChoice: async () => {
          if (failing) throw new Error('no answer');
          return { ...(await base.dawChoice()), daw: 'REAPER' };
        },
      },
      { daw: { daw: 'Audacity' } },
    );
    await production();
    // No read has succeeded: the report's tool stands in.
    await chip(/^Audacity/);
    failing = false;
    await act(async () => {
      engineChanged();
    });
    await chip(/^REAPER/);
    // The next read fails: the chip keeps the tool it was told, it does not fall back to the report.
    failing = true;
    await act(async () => {
      engineChanged();
    });
    expect(await chip(/^REAPER/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Audacity/ })).toBeNull();
  });

  it("words an Audacity project switched to REAPER with REAPER's facts, never the ones Audacity answered with", async () => {
    const api = mount(
      {},
      { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', running: true, pipe: 'answering', openProject: 'linked', linkedFile: 'Book One.aup3' } },
    );
    await production();
    const audacity = await chip(/^Audacity/);
    expect(isLinkedTone(audacity)).toBe(true);
    await act(async () => {
      engineChanged(await api.dawChoose('REAPER'));
    });
    // REAPER is not running in this project (the report is Audacity's): not the green "linked" the Audacity link answered with.
    const reaper = await chip(/^REAPER: Not running/);
    expect(isLinkedTone(reaper)).toBe(false);
  });

  it('uses the capability report with no project open', async () => {
    const base = createMockApi({}, { daw: { daw: 'Audacity' } });
    mount({ dawChoice: choosing(base, { daw: 'REAPER', hasProject: false }) }, { daw: { daw: 'Audacity' } });
    await production();
    expect(await chip(/^Audacity/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^REAPER/ })).toBeNull();
  });

  it("shows the report until the first read answers, then the project's tool", async () => {
    const base = createMockApi({}, { daw: { daw: 'REAPER' } });
    let answer: (choice: DawChoice) => void = () => {};
    mount({ dawChoice: () => new Promise<DawChoice>((resolve) => (answer = resolve)) }, { daw: { daw: 'REAPER' } });
    await production();
    await chip(/^REAPER/);
    await act(async () => {
      answer({ ...(await base.dawChoice()), daw: 'Audacity' });
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: /^REAPER/ })).toBeNull());
    expect(await chip(/^Audacity: Not running/)).toBeTruthy();
  });
});

describe("each signal that can change the project's tool is enough on its own", () => {
  // The mock's project switch fires every signal at once, so these drive one signal at a time through the port the app listens on.
  const listeners = <T,>() => {
    const all = new Set<(value: T) => void>();
    return { all, subscribe: (listener: (value: T) => void) => (all.add(listener), () => void all.delete(listener)) };
  };

  it('a project attach alone re-reads the choice, without a capability change or a Record-with change', async () => {
    const base = createMockApi({}, { daw: { daw: 'REAPER' } });
    const now = { daw: 'REAPER' };
    const attach = listeners<Parameters<Parameters<typeof base.subscribeProjectAttach>[0]>[0]>();
    mount({ dawChoice: choosing(base, now), subscribeProjectAttach: attach.subscribe }, { daw: { daw: 'REAPER' } });
    await production();
    await chip(/^REAPER/);
    now.daw = 'Audacity';
    await act(async () => {
      for (const listener of attach.all) listener({ attached: true });
    });
    expect(await chip(/^Audacity: Not running/)).toBeTruthy();
  });

  it('a capability change alone re-reads the choice, without a project attach or a Record-with change', async () => {
    const base = createMockApi({}, { daw: { daw: 'REAPER' } });
    const now = { daw: 'REAPER' };
    const caps = listeners<DawCapabilities>();
    mount({ dawChoice: choosing(base, now), subscribeDawCapabilities: caps.subscribe }, { daw: { daw: 'REAPER' } });
    await production();
    await chip(/^REAPER/);
    now.daw = 'Audacity';
    const report = await base.dawCapabilities();
    await act(async () => {
      for (const listener of caps.all) listener(report);
    });
    expect(await chip(/^Audacity: Not running/)).toBeTruthy();
  });

  it('Start Audacity moves the chip to Audacity\'s own state, never "REAPER: Not running" (the second symptom of #3382 d)', async () => {
    mount({}, { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', linkedFile: 'Book One.aup3' } });
    await production();
    const idle = await chip(/^Audacity: Not running/);
    expect(isLinkedTone(idle)).toBe(false);
    fireEvent.click(idle);
    fireEvent.click(await screen.findByRole('button', { name: 'Start Audacity' }));
    // The panel's card shows Audacity answering; the chip behind it is reachable once the panel is closed.
    await waitFor(() => expect(screen.getByRole('group', { name: 'Audacity connection' }).getAttribute('data-audacity-state')).toBe('answering'));
    fireEvent.click(screen.getByRole('button', { name: 'Close the engine panel' }));
    // Audacity answers a moment after the start: the chip is Audacity's green "linked" state, and no REAPER chip showed up on the way.
    const linked = await chip(/^Audacity: (Linked|Connected)/);
    expect(isLinkedTone(linked)).toBe(true);
    expect(screen.queryByRole('button', { name: /^REAPER/ })).toBeNull();
  });

  it("the Audacity link is read again on a Record-with change and on a project attach, so the chip and the panel never wait for the host's next poll", async () => {
    const base = createMockApi({}, { daw: { daw: 'REAPER' } });
    const reads = vi.fn(() => base.audacityLink());
    const attach = listeners<Parameters<Parameters<typeof base.subscribeProjectAttach>[0]>[0]>();
    mount({ audacityLink: reads, subscribeProjectAttach: attach.subscribe }, { daw: { daw: 'REAPER' } });
    await production();
    await chip(/^REAPER/);
    await waitFor(() => expect(reads).toHaveBeenCalled());
    const afterMount = reads.mock.calls.length;
    await act(async () => {
      engineChanged();
    });
    await waitFor(() => expect(reads.mock.calls.length).toBeGreaterThan(afterMount));
    const afterEngine = reads.mock.calls.length;
    await act(async () => {
      for (const listener of attach.all) listener({ attached: true });
    });
    await waitFor(() => expect(reads.mock.calls.length).toBeGreaterThan(afterEngine));
  });
});
