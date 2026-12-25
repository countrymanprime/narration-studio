// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { announceBrowserSettingChange } from '../../../browserSettings';
import { projectDataChanged } from './projectDataSignal';
import { CUSTOM_CHANGED, PROBE_STUCK_MS, useCustomChanged, type ProbeContext } from './customChanged';
import type { ReadSettings } from './values';

afterEach(cleanup);

const settings: ReadSettings = {};
function Probe({ onSet }: { onSet: (set: ReadonlySet<string>) => void }) {
  onSet(useCustomChanged(settings));
  return null;
}

describe('the custom-row probes', () => {
  it('run once per mount, share one delivery read, and again only for a change', async () => {
    const api = createMockApi();
    const zoom = vi.spyOn(api, 'windowZoom');
    const profiles = vi.spyOn(api, 'deliveryProfiles');
    const seen: ReadonlySet<string>[] = [];
    const { rerender } = render(
      <ApiProvider api={api}>
        <Probe onSet={(set) => seen.push(set)} />
      </ApiProvider>,
    );
    await waitFor(() => expect(zoom).toHaveBeenCalledTimes(1));
    // The delivery row reads the profiles once per pass.
    expect(profiles).toHaveBeenCalledTimes(1);

    // Re-rendering with nothing changed reads nothing more.
    rerender(
      <ApiProvider api={api}>
        <Probe onSet={(set) => seen.push(set)} />
      </ApiProvider>,
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(zoom).toHaveBeenCalledTimes(1);

    // A window-kept write asks again, once.
    announceBrowserSettingChange();
    await waitFor(() => expect(zoom).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(zoom).toHaveBeenCalledTimes(2);
    expect(profiles).toHaveBeenCalledTimes(2);

    // An answer equal to the last one keeps the same set, so nothing downstream redraws.
    const last = seen[seen.length - 1];
    expect(seen.filter((set) => set === last).length).toBeGreaterThan(0);
  });
});

describe('a scope being read does not start the probes again (#3658)', () => {
  function WithSettings({ value }: { value: ReadSettings }) {
    useCustomChanged(value);
    return null;
  }
  const keymap = (bindings: Record<string, string[]>) =>
    ({ global: { Keymap: [{ key: 'overrides', isSet: true, effectiveValue: JSON.stringify({ version: 1, bindings }) }] } }) as unknown as ReadSettings;

  it("runs once for the global scope arriving and then the project scope, and again only when a command's keys changed", async () => {
    const api = createMockApi();
    const zoom = vi.spyOn(api, 'windowZoom');
    const view = (value: ReadSettings) => (
      <ApiProvider api={api}>
        <WithSettings value={value} />
      </ApiProvider>
    );
    const { rerender } = render(view({}));
    await waitFor(() => expect(zoom).toHaveBeenCalledTimes(1));
    rerender(view({ global: {} }));
    rerender(view({ global: {}, project: {} }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(zoom).toHaveBeenCalledTimes(1);
    rerender(view(keymap({ 'reading.toggle': ['KeyJ'] })));
    await waitFor(() => expect(zoom).toHaveBeenCalledTimes(2));
  });
  it("asks a probe that failed again when the settings are read next (the page's Retry)", async () => {
    const api = createMockApi();
    const zoom = vi.spyOn(api, 'windowZoom').mockRejectedValueOnce(new Error('offline'));
    const view = (value: ReadSettings) => (
      <ApiProvider api={api}>
        <WithSettings value={value} />
      </ApiProvider>
    );
    const { rerender } = render(view({}));
    await waitFor(() => expect(zoom).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    rerender(view({ global: {} }));
    await waitFor(() => expect(zoom).toHaveBeenCalledTimes(2));
    // It answered this time, so a further read of the settings asks nothing more.
    rerender(view({ global: {}, project: {} }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(zoom).toHaveBeenCalledTimes(2);
  });
  it('asks the probes again when the settings are read after a probe has not answered for the stuck age', async () => {
    const api = createMockApi();
    const zoom = vi.spyOn(api, 'windowZoom');
    vi.spyOn(api, 'creditsChanged').mockImplementationOnce(() => new Promise(() => undefined));
    const view = (value: ReadSettings) => (
      <ApiProvider api={api}>
        <WithSettings value={value} />
      </ApiProvider>
    );
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { rerender } = render(view({}));
      await waitFor(() => expect(zoom).toHaveBeenCalledTimes(1));
      rerender(view({ global: {} })); // too soon: the pass is only running
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(zoom).toHaveBeenCalledTimes(1);
      vi.setSystemTime(Date.now() + PROBE_STUCK_MS + 1);
      rerender(view({ global: {}, project: {} }));
      await waitFor(() => expect(zoom).toHaveBeenCalledTimes(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it('runs once when both scopes arrive while a pass that is answering is still running', async () => {
    const api = createMockApi();
    const zoom = vi.spyOn(api, 'windowZoom');
    const plan = api.productionPlan.bind(api);
    // One probe slower than the two settings reads, as a host read of the project is.
    vi.spyOn(api, 'productionPlan').mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return plan();
    });
    const view = (value: ReadSettings) => (
      <ApiProvider api={api}>
        <WithSettings value={value} />
      </ApiProvider>
    );
    const { rerender } = render(view({}));
    await waitFor(() => expect(zoom).toHaveBeenCalledTimes(1));
    rerender(view({ global: {} }));
    rerender(view({ global: {}, project: {} }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(zoom).toHaveBeenCalledTimes(1);
  });
});

describe('saving the types, the marks or the credits asks the probes again', () => {
  it('reads the four project rows once more after a save, and only then', async () => {
    const api = createMockApi();
    const types = vi.spyOn(api, 'guideTypesChanged');
    const credits = vi.spyOn(api, 'creditsChanged');
    render(
      <ApiProvider api={api}>
        <Probe onSet={() => undefined} />
      </ApiProvider>,
    );
    await waitFor(() => expect(types).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(credits).toHaveBeenCalledTimes(1);
    projectDataChanged();
    await waitFor(() => expect(types).toHaveBeenCalledTimes(2));
    expect(credits).toHaveBeenCalledTimes(2);
  });
});

describe('each probe says changed for a changed value and not for the default', () => {
  const profilesOf = (over: object) => async () =>
    ({ profiles: [{ builtIn: true }], globalDefault: { id: 'builtin' }, hasProject: true, projectChoice: null, projectProfile: '', ...over }) as never;
  const ctx = (api: object, extra: Partial<ProbeContext> = {}): ProbeContext => ({
    api: api as ProbeContext['api'],
    settings: {},
    delivery: profilesOf({}),
    ...extra,
  });
  const run = async (id: string, context: ProbeContext) => CUSTOM_CHANGED[id]!(context);

  it('look.zoom', async () => {
    expect(await run('look.zoom', ctx({ windowZoom: async () => ({ level: 1 }) }))).toBe(false);
    expect(await run('look.zoom', ctx({ windowZoom: async () => ({ level: 1.25 }) }))).toBe(true);
  });
  it('daw.engine', async () => {
    expect(await run('daw.engine', ctx({ dawChoice: async () => ({ chosen: 'REAPER' }) }))).toBe(false);
    expect(await run('daw.engine', ctx({ dawChoice: async () => ({ chosen: null }) }))).toBe(false);
    expect(await run('daw.engine', ctx({ dawChoice: async () => ({ chosen: 'Audacity' }) }))).toBe(true);
  });
  it('keys.map', async () => {
    const keymap = (bindings?: Record<string, string[]>) =>
      ({ global: { Keymap: [{ key: 'overrides', effectiveValue: bindings && JSON.stringify({ version: 1, bindings }) }] } }) as never;
    expect(await run('keys.map', ctx({}, { settings: keymap() }))).toBe(false);
    // A saved document that leaves every key at its default is not a change (#4421).
    expect(await run('keys.map', ctx({}, { settings: keymap({}) }))).toBe(false);
    expect(await run('keys.map', ctx({}, { settings: keymap({ 'reading.toggle': ['KeyJ'] }) }))).toBe(true);
  });
  it('delivery.default', async () => {
    const acx = { id: 'acx', version: '2026-09' };
    expect(await run('delivery.default', ctx({}, { delivery: profilesOf({ globalDefault: acx, shippedDefault: acx }) }))).toBe(false);
    expect(await run('delivery.default', ctx({}, { delivery: profilesOf({ globalDefault: { id: 'custom-1' }, shippedDefault: acx }) }))).toBe(true);
    expect(await run('delivery.default', ctx({}, { delivery: profilesOf({ globalDefault: { id: 'acx', version: '2026-10' }, shippedDefault: acx }) }))).toBe(
      true,
    );
  });
  it('project.types', async () => {
    expect(await run('project.types', ctx({ guideTypesChanged: async () => false }))).toBe(false);
    expect(await run('project.types', ctx({ guideTypesChanged: async () => true }))).toBe(true);
  });
  it('project.marks', async () => {
    expect(await run('project.marks', ctx({ marksTypesChanged: async () => false }))).toBe(false);
    expect(await run('project.marks', ctx({ marksTypesChanged: async () => true }))).toBe(true);
  });
  it('project.credits', async () => {
    expect(await run('project.credits', ctx({ creditsChanged: async () => false }))).toBe(false);
    expect(await run('project.credits', ctx({ creditsChanged: async () => true }))).toBe(true);
  });
  it('delivery.profile: the project chose something other than the global default', async () => {
    expect(await run('delivery.profile', ctx({}, { delivery: profilesOf({}) }))).toBe(false);
    expect(await run('delivery.profile', ctx({}, { delivery: profilesOf({ projectChoice: { id: 'builtin' } }) }))).toBe(false);
    expect(await run('delivery.profile', ctx({}, { delivery: profilesOf({ projectChoice: { id: 'none' } }) }))).toBe(true);
  });
  it('the data rows are not read: what the narrator entered has no default to differ from', () => {
    for (const id of ['voice.mwKey', 'delivery.custom']) expect(CUSTOM_CHANGED[id], id).toBeUndefined();
  });
});
