// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { failTwiceMore, fakeClock } from '../../fixtures/toasts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '../../overlay/overlayService';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import type { VoiceTracksState } from '../../api/contracts/voiceTracks';
import { useVoiceTracks } from './useVoiceTracks';
import { VoiceSetupProvider } from './voiceLayout';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

type Hook = ReturnType<typeof useVoiceTracks>;

/** A host whose saves answer when the test says, so two calls can be in flight and answer in either order. */
function slowHost() {
  const api = createMockApi();
  api.guideEntities = async () => [];
  api.voiceTracksGet = async () => state({});
  const pending: Array<{ args: unknown[]; answer: (state: VoiceTracksState) => void }> = [];
  const hold = (...args: unknown[]) => new Promise<VoiceTracksState>((answer) => pending.push({ args, answer }));
  api.voiceTracksSetCharacters = vi.fn((track: string, ids: string[]) => hold('characters', track, ids));
  api.voiceTracksSetLayout = vi.fn((layout) => hold('layout', layout));
  return { api, pending };
}

const quiet = () => {};

/** A host that reads once and then never again, whose Voice switch saves the test answers or refuses. */
function refusingHost() {
  const api = createMockApi();
  api.guideEntities = async () => [];
  let reads = 0;
  api.voiceTracksGet = async () => {
    reads += 1;
    if (reads > 1) throw new Error('could not read');
    return state({});
  };
  const pending: Array<{ answer: (state: VoiceTracksState) => void; refuse: (reason: Error) => void }> = [];
  api.voiceTracksSetNotAVoice = () => new Promise<VoiceTracksState>((answer, refuse) => pending.push({ answer, refuse }));
  return { api, pending };
}

function mount(api: ReturnType<typeof createMockApi>, notify: (message: string, tone?: string) => void = quiet, projectFolder = 'C:/Projects/Alice') {
  const hook: { current?: Hook } = {};
  function Probe() {
    hook.current = useVoiceTracks(notify);
    return null;
  }
  const tree = (folder: string) => (
    <ApiProvider api={api}>
      <VoiceSetupProvider projectFolder={folder}>
        <Probe />
      </VoiceSetupProvider>
    </ApiProvider>
  );
  const { rerender } = render(tree(projectFolder));
  return Object.assign(hook as { current: Hook }, { switchProject: (folder: string) => rerender(tree(folder)) });
}

/** Two hooks on one provider, as the Settings row and the Engine panel are. */
function mountTwo(api: ReturnType<typeof createMockApi>) {
  const first: { current?: Hook } = {};
  const second: { current?: Hook } = {};
  function A() {
    first.current = useVoiceTracks(quiet);
    return null;
  }
  function B() {
    second.current = useVoiceTracks(quiet);
    return null;
  }
  render(
    <ApiProvider api={api}>
      <VoiceSetupProvider projectFolder="C:/Projects/Alice">
        <A />
        <B />
      </VoiceSetupProvider>
    </ApiProvider>,
  );
  return { first: first as { current: Hook }, second: second as { current: Hook } };
}

function state(patch: Partial<VoiceTracksState>): VoiceTracksState {
  return { layout: 'folders', narratorCharacter: '', narratorGuids: [], notVoiceGuids: [], tracks: [], ...patch };
}

describe('saving the voice setup', () => {
  it('two ticks before the first save answers send both characters', async () => {
    const { api, pending } = slowHost();
    const hook = mount(api);
    await act(async () => {});
    act(() => hook.current.setTrackCharacters('Extras', ['a']));
    act(() => hook.current.setTrackCharacters('Extras', [...(hook.current.setup.tracks[0]?.characters ?? []), 'b']));
    expect(pending.map((call) => call.args)).toEqual([
      ['characters', 'Extras', ['a']],
      ['characters', 'Extras', ['a', 'b']],
    ]);
  });

  it('an answer that comes back after a newer save does not replace it', async () => {
    const { api, pending } = slowHost();
    const hook = mount(api);
    await act(async () => {});
    act(() => hook.current.setLayout('flat'));
    act(() => hook.current.setLayout('folders'));
    await act(async () => pending[1].answer(state({ layout: 'folders' })));
    await act(async () => pending[0].answer(state({ layout: 'flat' })));
    expect(hook.current.setup.layout).toBe('folders');
  });

  it('a refused save re-reads the setup, and a failed re-read says so too', async () => {
    const api = createMockApi();
    api.guideEntities = async () => [];
    let reads = 0;
    api.voiceTracksGet = async () => {
      reads += 1;
      if (reads > 1) throw new Error('the voice tracks file was written by a newer version of the app');
      return state({});
    };
    api.voiceTracksSetLayout = async () => {
      throw new Error('that voice setup is not valid: unknown layout');
    };
    const notify = vi.fn();
    const stable = (message: string, tone?: string) => notify(message, tone);
    const hook = mount(api, stable);
    await act(async () => {});
    await act(async () => hook.current.setLayout('flat'));
    await act(async () => {});
    const errors = notify.mock.calls.filter(([, tone]) => tone === 'error').map(([message]) => String(message));
    expect(errors).toHaveLength(2);
    expect(errors[1]).toContain('newer version');
  });

  it('a newer save from another hook on the same setup is not undone by an older answer', async () => {
    const { api, pending } = slowHost();
    const { first, second } = mountTwo(api);
    await act(async () => {});
    act(() => first.current.setLayout('folders'));
    act(() => second.current.setLayout('flat'));
    await act(async () => pending[1].answer(state({ layout: 'flat' })));
    await act(async () => pending[0].answer(state({ layout: 'folders' })));
    expect(first.current.setup.layout).toBe('flat');
  });

  it('a save answered after the project changed is dropped', async () => {
    const { api, pending } = slowHost();
    api.voiceTracksGet = async () => state({ layout: 'flat' });
    const hook = mount(api);
    await act(async () => {});
    act(() => hook.current.setLayout('folders'));
    act(() => hook.switchProject('C:/Projects/Other'));
    await act(async () => {});
    await act(async () => pending[0].answer(state({ layout: 'folders' })));
    expect(hook.current.setup.layout).toBe('flat');
  });

  it('marking a child as not a voice shows at once, and a refused write says so and puts the switch back', async () => {
    const api = createMockApi();
    api.guideEntities = async () => [];
    api.voiceTracksGet = async () => state({});
    api.voiceTracksSetNotAVoice = async () => {
      throw new Error('could not save the voice setup');
    };
    const notify = vi.fn();
    const stable = (message: string, tone?: string) => notify(message, tone);
    const hook = mount(api, stable);
    await act(async () => {});
    await act(async () => hook.current.setNotAVoice('{AAAA}', true));
    await act(async () => {});
    expect(notify.mock.calls.some(([message, tone]) => tone === 'error' && String(message).includes('could not save'))).toBe(true);
    expect(hook.current.setup.notVoiceGuids).toEqual([]);
  });

  it('says what a change moved once it is saved, and says nothing when the save is refused', async () => {
    const api = createMockApi();
    api.guideEntities = async () => [];
    api.voiceTracksGet = async () => state({});
    api.voiceTracksSetNotAVoice = vi.fn(async (guid: string) => {
      if (guid === '{BAD}') throw new Error('could not save the voice setup');
      return state({ notVoiceGuids: [guid.toLowerCase()] });
    });
    const notify = vi.fn();
    const stable = (message: string, tone?: string) => notify(message, tone);
    const hook = mount(api, stable);
    await act(async () => {});
    await act(async () => hook.current.setNotAVoice('{BAD}', true, 'Keys moved.'));
    await act(async () => {});
    expect(notify).not.toHaveBeenCalledWith('Keys moved.', 'info');
    await act(async () => hook.current.setNotAVoice('{GOOD}', true, 'Keys moved.'));
    await act(async () => {});
    expect(notify).toHaveBeenCalledWith('Keys moved.', 'info');
  });

  it('marking a child shows the lower-case GUID at once, and unmarking removes it', async () => {
    const { api, pending } = slowHost();
    api.voiceTracksSetNotAVoice = vi.fn(
      (guid: string, flag: boolean) => new Promise<VoiceTracksState>((answer) => pending.push({ args: [guid, flag], answer })),
    );
    const hook = mount(api);
    await act(async () => {});
    await act(async () => hook.current.setNotAVoice('{AAAA}', true));
    expect(hook.current.setup.notVoiceGuids).toEqual(['{aaaa}']);
    await act(async () => pending[0].answer(state({ notVoiceGuids: ['{aaaa}'] })));
    await act(async () => hook.current.setNotAVoice('{aaaa}', false));
    expect(hook.current.setup.notVoiceGuids).toEqual([]);
  });

  it('a refused save whose re-read fails restores the layout before the save', async () => {
    const api = createMockApi();
    api.guideEntities = async () => [];
    let reads = 0;
    api.voiceTracksGet = async () => {
      reads += 1;
      if (reads > 1) throw new Error('could not read');
      return state({ layout: 'flat' });
    };
    api.voiceTracksSetLayout = async () => {
      throw new Error('that voice setup is not valid: unknown layout');
    };
    const hook = mount(api);
    await act(async () => {});
    await act(async () => hook.current.setLayout('folders'));
    await act(async () => {});
    expect(hook.current.setup.layout).toBe('flat');
  });

  it('two changes that both fail, with the re-read failing, show the last saved value', async () => {
    const { api, pending } = refusingHost();
    const hook = mount(api);
    await act(async () => {});
    act(() => hook.current.setNotAVoice('{AAAA}', true));
    act(() => hook.current.setNotAVoice('{BBBB}', true));
    await act(async () => pending.forEach((call) => call.refuse(new Error('could not save'))));
    expect(hook.current.setup.notVoiceGuids).toEqual([]);
  });

  it('keeps an earlier save that succeeded when a later one fails', async () => {
    const { api, pending } = refusingHost();
    const hook = mount(api);
    await act(async () => {});
    act(() => hook.current.setNotAVoice('{AAAA}', true));
    act(() => hook.current.setNotAVoice('{BBBB}', true));
    await act(async () => pending[0].answer(state({ notVoiceGuids: ['{aaaa}'] })));
    await act(async () => pending[1].refuse(new Error('could not save')));
    expect(hook.current.setup.notVoiceGuids).toEqual(['{aaaa}']);
  });

  it('shows an earlier save that answers after a later one has failed', async () => {
    const { api, pending } = refusingHost();
    const hook = mount(api);
    await act(async () => {});
    act(() => hook.current.setNotAVoice('{AAAA}', true));
    act(() => hook.current.setNotAVoice('{BBBB}', true));
    await act(async () => pending[1].refuse(new Error('could not save')));
    await act(async () => pending[0].answer(state({ notVoiceGuids: ['{aaaa}'] })));
    expect(hook.current.setup.notVoiceGuids).toEqual(['{aaaa}']);
  });

  it('does not read the Story Bible when the caller does not need its characters', async () => {
    const api = createMockApi();
    const entities = vi.spyOn(api, 'guideEntities');
    function Probe() {
      useVoiceTracks(quiet, { characters: false });
      return null;
    }
    render(
      <ApiProvider api={api}>
        <VoiceSetupProvider projectFolder="C:/Projects/Alice">
          <Probe />
        </VoiceSetupProvider>
      </ApiProvider>,
    );
    await act(async () => {});
    expect(entities).not.toHaveBeenCalled();
  });

  // Issue #3850: which card says it is the caller's; the hook says the characters are unread until a read works.
  it('the characters stay unread from a failed read until one works', async () => {
    const api = createMockApi();
    let reads = 0;
    api.guideEntities = async () => {
      reads += 1;
      if (reads === 1) throw new Error('the Story Bible is busy');
      return [];
    };
    api.voiceTracksGet = async () => state({});
    const hook = mount(api);
    await act(async () => {});
    expect(hook.current.charactersAgain.failure?.why).toContain('busy');
    await act(async () => hook.current.charactersAgain.run());
    expect(reads).toBe(2);
    expect(hook.current.charactersAgain.unread).toBe(false);
  });

  it('a failed read of the project voice setup is read again by itself, said once by its name if it keeps failing, and taken away when it works', async () => {
    const api = createMockApi();
    api.guideEntities = async () => [];
    let fail = true;
    let reads = 0;
    api.voiceTracksGet = async () => {
      reads += 1;
      if (fail) throw new Error('the voice tracks file is unreadable');
      return state({});
    };
    fakeClock();
    const { first } = mountTwo(api);
    await act(async () => {});
    expect(first.current.setupAgain.unread).toBe(true);
    expect(overlay.getSnapshot().toasts).toEqual([]);
    await failTwiceMore();
    const { toasts } = overlay.getSnapshot();
    expect(toasts.map((toast) => toast.text)).toEqual(['The voice setup could not be read. The app keeps trying. Reason: the voice tracks file is unreadable']);
    expect(toasts[0].action).toBeUndefined();
    fail = false;
    const before = reads;
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(reads).toBe(before + 1);
    expect(first.current.setupAgain.unread).toBe(false);
    expect(overlay.getSnapshot().toasts).toEqual([]);
  });

  // A tick on the stand-in would replace the saved assignment.
  it('a read of the setup whose answer a save outdated is read again, so the setup is never taken for read while it is not', async () => {
    const api = createMockApi();
    api.guideEntities = async () => [];
    const answers: Array<{ answer: (state: VoiceTracksState) => void; refuse: (reason: Error) => void }> = [];
    api.voiceTracksGet = () => new Promise<VoiceTracksState>((answer, refuse) => answers.push({ answer, refuse }));
    api.voiceTracksSetLayout = () => new Promise(() => {});
    const hook = mount(api);
    await act(async () => answers[0].refuse(new Error('locked')));
    expect(hook.current.setupAgain.unread).toBe(true);
    act(() => void hook.current.setupAgain.run());
    act(() => hook.current.setLayout('folders'));
    await act(async () => answers[1].answer(state({})));
    expect(hook.current.setupAgain.unread).toBe(true);
    expect(answers).toHaveLength(3);
    const saved = [{ track: 'Queen', characters: ['e-queen'], guids: [] }];
    await act(async () => answers[2].answer(state({ tracks: saved })));
    expect(hook.current.setupAgain.unread).toBe(false);
    expect(hook.current.setup.tracks).toEqual(saved);
  });
});
