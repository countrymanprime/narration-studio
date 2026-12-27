// @vitest-environment jsdom
// The shared unsaved-drafts mechanism proves its exits without any screen: the Script page is replaced by a probe that registers one dirty draft, and every way out of a
// page the shell has asks the same question, once per exit on a fresh mount (a question makes the nav and Back inert, so one mounted app cannot take them in turn) (#3400).
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { ApiProvider } from './api/ApiContext';
import { createMockApi } from './api/mockApi';
import { CommandRouter } from './input/router';
import { overlay } from './overlay/overlayService';
import { ThemeProvider } from './theme/ThemeContext';
import { useUnsavedDraft } from './studio/drafts/unsavedDrafts';

// These cases press Back and Forward one after another far faster than a narrator: each press stands for a later one. The half second between two is
// App.backLayers.test.tsx's (#4771).
vi.mock('./input/stepGap', () => ({ STEP_GAP_MS: 0, tooSoon: () => false, layerStepped: () => {}, forgetSteps: () => {} }));

const probe = vi.hoisted(() => ({
  saves: vi.fn(),
  hang: false,
  landCleans: false,
  setDirty: (_dirty: boolean) => {},
  blurSave: false,
  refocus: false,
  inDialog: false,
  land: undefined as ((saved: boolean) => void) | undefined,
}));
vi.mock('./components/script/page/ScriptPage', () => ({
  ScriptPage: function ProbePage() {
    // A blur-saving field holds nothing until the focus leaves it (`blurSave`), the way a Settings row or a due date does.
    const [dirty, setDirty] = useState(!probe.blurSave);
    probe.setDirty = setDirty;
    useUnsavedDraft('probe-draft', {
      dirty,
      label: 'a probe note',
      save: async () => {
        if (probe.hang)
          return new Promise<boolean>((resolve) => {
            probe.land = (saved: boolean) => {
              if (saved && probe.landCleans) setDirty(false);
              resolve(saved);
            };
          });
        probe.saves();
        setDirty(false);
        return true;
      },
      discard: () => setDirty(false),
    });
    const field = probe.blurSave ? (
      <input
        aria-label="Blur-save field"
        onBlur={(event) => {
          setDirty(true);
          if (probe.refocus) {
            const box = event.currentTarget;
            setTimeout(() => box.focus(), 0);
          }
        }}
      />
    ) : null;
    return (
      <>
        <h1>Probe page</h1>
        {probe.inDialog ? (
          <div role="dialog" aria-label="Probe panel">
            {field}
          </div>
        ) : (
          field
        )}
      </>
    );
  },
}));

configure({ asyncUtilTimeout: 12_000 });
beforeEach(() => {
  probe.saves.mockClear();
  probe.hang = false;
  probe.landCleans = false;
  probe.blurSave = false;
  probe.refocus = false;
  probe.inDialog = false;
  probe.land = undefined;
  window.history.replaceState(null, '', '/');
  document.title = '';
  for (const toast of overlay.getSnapshot().toasts) overlay.dismissToast(toast.id);
});
afterEach(cleanup);

const mount = async (api = createMockApi()) => {
  render(
    <ThemeProvider>
      <ApiProvider api={api}>
        <CommandRouter>
          <App />
        </CommandRouter>
      </ApiProvider>
    </ThemeProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Production' });
  fireEvent.click(screen.getAllByRole('button', { name: 'Script' })[0]!);
  await screen.findByRole('heading', { name: 'Probe page' });
  await waitFor(() => expect(window.location.pathname).toBe('/script'));
};
const runFromJump = async (label: string) => {
  fireEvent.click(screen.getByRole('button', { name: /^Jump to or run…/ }));
  fireEvent.change(await screen.findByRole('combobox', { name: 'Jump menu' }), { target: { value: `> ${label}` } });
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(`^${label}`) }));
};
const question = () => screen.findByRole('alertdialog', { name: 'Unsaved changes' });

/**
 * Left for Production: its page is drawn, not only its address. A browser Back shows "/" at once, before the app has put the page back and, on leaving,
 * gone back again; a test that ended on the address left those moves queued, and one landed in the next test and took it back to Production (#4878).
 */
const onProduction = () => {
  expect(screen.getByRole('heading', { level: 1, name: 'Production' })).toBeTruthy();
  expect(window.location.pathname).toBe('/');
};

const exits: Record<string, { go: () => unknown; left: () => void }> = {
  'the nav': {
    go: () => fireEvent.click(screen.getAllByRole('button', { name: 'Production' })[0]!),
    left: onProduction,
  },
  'a jump menu Go to row': { go: () => runFromJump('Go to Production'), left: onProduction },
  'the jump menu Back': { go: () => runFromJump('Back'), left: onProduction },
  'Alt+Left': {
    go: () => fireEvent.keyDown(document, { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true }),
    left: onProduction,
  },
  'the mouse back button': { go: () => fireEvent.mouseUp(document, { button: 3 }), left: onProduction },
  'a browser Back': { go: () => act(() => window.history.back()), left: onProduction },
  'Switch project from the jump menu': {
    go: () => runFromJump('Switch project…'),
    left: () => expect(screen.getByRole('heading', { name: 'Choose your project' })).toBeTruthy(),
  },
  'Switch project from the header': {
    go: () => fireEvent.click(within(screen.getAllByRole('banner')[0]!).getByRole('button', { name: /, switch project$/ })),
    left: () => expect(screen.getByRole('heading', { name: 'Choose your project' })).toBeTruthy(),
  },
};

describe('every exit of a page that holds a draft asks (#3400)', () => {
  for (const [name, exit] of Object.entries(exits)) {
    it(`${name}: Keep editing keeps the page and the draft, and Save & continue saves it, then leaves`, async () => {
      await mount();
      await exit.go();
      fireEvent.click(within(await question()).getByRole('button', { name: 'Keep editing' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() => expect(window.location.pathname).toBe('/script'));
      expect(screen.getByRole('heading', { name: 'Probe page' })).toBeTruthy();
      expect(probe.saves).not.toHaveBeenCalled();
      await exit.go();
      fireEvent.click(within(await question()).getByRole('button', { name: 'Save & continue' }));
      await waitFor(() => exit.left());
      expect(probe.saves).toHaveBeenCalledTimes(1);
    });

    it(`${name}: Discard & continue leaves and saves nothing`, async () => {
      await mount();
      await exit.go();
      fireEvent.click(within(await question()).getByRole('button', { name: 'Discard & continue' }));
      await waitFor(() => exit.left());
      expect(probe.saves).not.toHaveBeenCalled();
    });
  }
});

// A field that takes the focus back whenever it loses it must not keep an exit from ever deciding: each exit settles the field once, then asks (#3541).
describe('an exit with a field that takes the focus back on blur still ends in a question (#3541)', () => {
  for (const [name, exit] of Object.entries(exits)) {
    it(`${name}: the question opens`, async () => {
      probe.blurSave = true;
      probe.refocus = true;
      await mount();
      act(() => screen.getByLabelText('Blur-save field').focus());
      await exit.go();
      fireEvent.click(within(await question()).getByRole('button', { name: 'Keep editing' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(window.location.pathname).toBe('/script');
      expect(probe.saves).not.toHaveBeenCalled();
    });
  }
});

describe('closing the window with a registered draft held asks, and the host is answered (#3526)', () => {
  const mountWithHost = async () => {
    let request: (() => void) | undefined;
    const base = createMockApi();
    const windowCloseAnswer = vi.fn(async () => {});
    const windowCloseAsked = vi.fn(async () => {});
    const windowCloseGuard = vi.fn(async () => {});
    const api = {
      ...base,
      windowCloseAnswer,
      windowCloseAsked,
      windowCloseGuard,
      subscribeWindowCloseRequested: (listener: () => void) => {
        request = listener;
        return () => {};
      },
    };
    await mount(api);
    return { request: () => act(() => request!()), windowCloseAnswer, windowCloseAsked, windowCloseGuard };
  };

  it('Cancel answers no and keeps the draft; Save & continue saves it, then answers yes', async () => {
    const host = await mountWithHost();
    host.request();
    expect(host.windowCloseAsked).toHaveBeenCalledTimes(1);
    fireEvent.click(within(await question()).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(false));
    expect(host.windowCloseAnswer).not.toHaveBeenCalledWith(true);
    expect(probe.saves).not.toHaveBeenCalled();
    host.request();
    fireEvent.click(within(await question()).getByRole('button', { name: 'Save & continue' }));
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
    expect(probe.saves).toHaveBeenCalledTimes(1);
  });

  it('Discard & continue answers yes and saves nothing', async () => {
    const host = await mountWithHost();
    host.request();
    fireEvent.click(within(await question()).getByRole('button', { name: 'Discard & continue' }));
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
    expect(probe.saves).not.toHaveBeenCalled();
  });

  it('a close request while another question is saving is still answered: the old save cannot clear it', async () => {
    probe.hang = true;
    const host = await mountWithHost();
    await runFromJump('Switch project…');
    fireEvent.click(within(await question()).getByRole('button', { name: 'Save & continue' }));
    await waitFor(() => expect(probe.land).toBeTypeOf('function'));
    host.request();
    expect(host.windowCloseAsked).toHaveBeenCalledTimes(1);
    await act(async () => probe.land!(true));
    // The first question's save landed; the close question must still be open and answerable.
    fireEvent.click(within(await question()).getByRole('button', { name: 'Discard & continue' }));
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
  });

  for (const inDialog of [false, true]) {
    it(`a blur-saving field with the caret in it asks on a close and Keep editing keeps it${inDialog ? ' (in a dialog-role panel)' : ''} (#3536)`, async () => {
      probe.blurSave = true;
      probe.inDialog = inDialog;
      const host = await mountWithHost();
      const field = screen.getByLabelText('Blur-save field');
      act(() => field.focus());
      await waitFor(() => expect(host.windowCloseGuard).toHaveBeenLastCalledWith(true));
      host.request();
      // The blur is what reports the edit as held; the close must wait for it, then ask.
      fireEvent.click(within(await question()).getByRole('button', { name: 'Keep editing' }));
      await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(false));
      expect(host.windowCloseAnswer).not.toHaveBeenCalledWith(true);
      expect(probe.saves).not.toHaveBeenCalled();
    });
  }

  it('a close with a field that takes the focus back on blur still ends in a question (#3536)', async () => {
    probe.blurSave = true;
    probe.refocus = true;
    const host = await mountWithHost();
    act(() => screen.getByLabelText('Blur-save field').focus());
    await waitFor(() => expect(host.windowCloseGuard).toHaveBeenLastCalledWith(true));
    host.request();
    fireEvent.click(within(await question()).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(false));
  });

  it('never answers yes before the narrator has answered', async () => {
    const host = await mountWithHost();
    host.request();
    await question();
    expect(host.windowCloseAnswer).not.toHaveBeenCalled();
  });
});

describe('a stop after an entry the router never numbered restores to where the page was (#3446 PB-1)', () => {
  it('a typed fragment, then two steps back, then Cancel: the address is the page again', async () => {
    await mount();
    // A fragment typed by hand pushes an entry with no state; the router never numbered it.
    act(() => {
      window.location.hash = '#a';
    });
    await waitFor(() => expect(window.location.hash).toBe('#a'));
    act(() => window.history.go(-2));
    fireEvent.click(within(await question()).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(window.location.pathname).toBe('/script'));
    expect(screen.getByRole('heading', { name: 'Probe page' })).toBeTruthy();
    expect((window.history.state as { idx?: number } | null)?.idx).toBeGreaterThan(0);
  });
});

describe('the message about a slow save goes with the text it speaks of (#3446 PB-2)', () => {
  it('Discard & continue clears "Saving is taking too long"', async () => {
    probe.hang = true;
    await mount();
    fireEvent.click(screen.getAllByRole('button', { name: 'Production' })[0]!);
    const asked = await question();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(within(asked).getByRole('button', { name: 'Save & continue' }));
      await act(async () => void vi.advanceTimersByTime(15_001));
    } finally {
      vi.useRealTimers();
    }
    const slow = () => overlay.getSnapshot().toasts.some((toast) => toast.text === 'Saving is taking too long. What you typed is still here.');
    await waitFor(() => expect(slow()).toBe(true));
    fireEvent.click(within(await question()).getByRole('button', { name: 'Discard & continue' }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(slow()).toBe(false);
  });
});

describe('the key that answered a question does not decide in the box the focus goes back to (#3457 B10b, B13)', () => {
  const press = (target: Element, init: KeyboardEventInit = {}, type: 'keydown' | 'keyup' = 'keydown') => {
    const event = new KeyboardEvent(type, { key: 'Enter', bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };
  const scene = () => {
    document.body.innerHTML = '<div role="alertdialog"><button id="keep">Keep editing</button></div><input id="alias" /><textarea id="note"></textarea>';
    const reached = vi.fn();
    const alias = document.getElementById('alias') as HTMLInputElement;
    alias.onkeydown = reached;
    return { keep: document.getElementById('keep')!, alias, note: document.getElementById('note')!, reached };
  };
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('a held Enter that answered the question does nothing in the box it returns to, however long it is held', () => {
    const { keep, alias, reached } = scene();
    press(keep);
    for (let n = 0; n < 5; n++) expect(press(alias, { repeat: true }).defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
    // Released: a held key that starts repeating later is a new press.
    press(alias, {}, 'keyup');
    expect(press(alias, { repeat: true }).defaultPrevented).toBe(false);
  });

  it('an auto-repeat inside a question, Enter or Space, answers nothing, and a fresh press still answers (#3457 qa round 4 B2)', () => {
    const { keep } = scene();
    const answered = vi.fn();
    keep.onclick = answered;
    keep.onkeydown = answered;
    for (const key of ['Enter', ' ']) {
      const held = press(keep, { key, repeat: true });
      expect(held.defaultPrevented).toBe(true);
    }
    expect(answered).not.toHaveBeenCalled();
    expect(press(keep, { key: 'Enter' }).defaultPrevented).toBe(false);
    expect(answered).toHaveBeenCalledTimes(1);
  });

  it('a keyup that never arrives does not leave the next hold dropped: a fresh Enter, or the window losing focus, ends the rule (#3457 qa round 6 A-1)', () => {
    const { keep, note } = scene();
    // The answering Enter, whose keyup is lost; the next Enter in the box is a fresh press, and its repeats are the narrator's own.
    press(keep);
    expect(press(note).defaultPrevented).toBe(false);
    expect(press(note, { repeat: true }).defaultPrevented).toBe(false);
    // The same through the window losing focus.
    press(keep);
    window.dispatchEvent(new Event('blur'));
    expect(press(note, { repeat: true }).defaultPrevented).toBe(false);
  });

  it('a deliberate Enter right after the answer reaches the box', () => {
    const { keep, alias, reached } = scene();
    press(keep);
    press(keep, {}, 'keyup');
    expect(press(alias).defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledTimes(1);
  });

  it('a space typed right after the question is answered reaches the box, and so does a newline in a textarea', () => {
    const { keep, alias, note, reached } = scene();
    press(keep);
    expect(press(alias, { key: ' ' }).defaultPrevented).toBe(false);
    expect(press(alias, { key: 'c' }).defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledTimes(2);
    // A fresh Enter in a textarea is a newline, however soon it comes.
    expect(press(note).defaultPrevented).toBe(false);
  });

  it('a held Enter that answered the question adds no newline to a textarea it returns to, until it is released (#3457 qa round 5 B2)', () => {
    const { keep, note } = scene();
    press(keep);
    for (let n = 0; n < 5; n++) expect(press(note, { repeat: true }).defaultPrevented).toBe(true);
    press(note, {}, 'keyup');
    expect(press(note, { repeat: true }).defaultPrevented).toBe(false);
  });
});

describe('a save that lands after the limit takes its slow-save message away (#3491 PB-2b)', () => {
  it('the toast "Saving is taking too long" is gone once the text is saved', async () => {
    probe.hang = true;
    await mount();
    fireEvent.click(screen.getAllByRole('button', { name: 'Production' })[0]!);
    const asked = await question();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(within(asked).getByRole('button', { name: 'Save & continue' }));
      await act(async () => void vi.advanceTimersByTime(15_001));
    } finally {
      vi.useRealTimers();
    }
    const slow = () => overlay.getSnapshot().toasts.some((toast) => toast.text === 'Saving is taking too long. What you typed is still here.');
    await waitFor(() => expect(slow()).toBe(true));
    await act(async () => probe.land?.(true));
    await waitFor(() => expect(slow()).toBe(false));
  });
});

describe('a save that lands after the limit does not take the exit by itself (#3479)', () => {
  it('closes the question and leaves the narrator on the page', async () => {
    probe.hang = true;
    probe.landCleans = true;
    await mount();
    fireEvent.click(screen.getAllByRole('button', { name: 'Production' })[0]!);
    const asked = await question();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(within(asked).getByRole('button', { name: 'Save & continue' }));
      await act(async () => void vi.advanceTimersByTime(15_001));
    } finally {
      vi.useRealTimers();
    }
    await act(async () => probe.land?.(true));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(window.location.pathname).toBe('/script');
  });

  it('does not hold back a later exit, once that question was answered again', async () => {
    probe.hang = true;
    probe.landCleans = true;
    await mount();
    fireEvent.click(screen.getAllByRole('button', { name: 'Production' })[0]!);
    const asked = await question();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(within(asked).getByRole('button', { name: 'Save & continue' }));
      await act(async () => void vi.advanceTimersByTime(15_001));
    } finally {
      vi.useRealTimers();
    }
    fireEvent.click(within(asked).getByRole('button', { name: 'Discard & continue' }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    // A later question whose draft goes away by itself still carries out its move.
    fireEvent.click(screen.getAllByRole('button', { name: 'Script' })[0]!);
    await screen.findByRole('heading', { name: 'Probe page' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Production' })[0]!);
    await question();
    await act(async () => probe.setDirty(false));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
  });
});
