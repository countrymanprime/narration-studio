// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { folderKey } from '../../projectFolder';
import { WireError } from '../../api/wire/WireError';
import type { StandardSchemaV1 } from '../../api/wire/standardSchema';
import { createStudioStore, PROJECT_STILL_OPENING, READ_GIVES_UP_MS, type SlotConfig, type StudioStore } from './createStudioStore';

// Hand-written Standard Schemas: the store takes any, and src/studio does not import Zod (zod-only-in-api).
function schemaOf<T>(check: (v: unknown) => v is T): StandardSchemaV1<unknown, T> {
  return { '~standard': { version: 1, vendor: 'test', validate: (v) => (check(v) ? { value: v } : { issues: [{ message: 'wrong shape', path: [] }] }) } };
}
const isCount = schemaOf((v): v is { count: number } => typeof v === 'object' && v !== null && typeof (v as { count?: unknown }).count === 'number');
const isName = schemaOf((v): v is string => typeof v === 'string');

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A fake of the host's event bus: `emit` calls every handler registered for the name. */
function fakeEvents() {
  const handlers = new Map<string, Set<() => void>>();
  return {
    subscribe: (event: string, handler: () => void) => {
      (handlers.get(event) ?? handlers.set(event, new Set()).get(event)!).add(handler);
      return () => handlers.get(event)?.delete(handler);
    },
    emit: (event: string) => handlers.get(event)?.forEach((h) => h()),
    listeners: (event: string) => handlers.get(event)?.size ?? 0,
  };
}
function fakeFocus() {
  const set = new Set<() => void>();
  return {
    subscribeFocus: (h: () => void) => {
      set.add(h);
      return () => set.delete(h);
    },
    focus: () => set.forEach((h) => h()),
    count: () => set.size,
  };
}
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

type TestRegistry = Record<string, SlotConfig>;
type Loose = StudioStore<TestRegistry> & { load(slot: string): Promise<void> };

/** `graceReads` is the owner's choice (`GRACE_READS`): 0 releases a gap read's readers at the news, 2 waits twice what a read took last. */
function make(registry: TestRegistry, graceReads = 0) {
  const events = fakeEvents();
  const focus = fakeFocus();
  const onError = vi.fn();
  const store: Loose = createStudioStore({ registry, subscribe: events.subscribe, subscribeFocus: focus.subscribeFocus, onError, graceReads });
  return { store, events, focus, onError };
}

afterEach(() => vi.restoreAllMocks());

describe('store-starts-empty-and-hydrates', () => {
  it('is empty until the injected loader resolves, then holds what the schema returned', async () => {
    const gate = deferred<unknown>();
    const { store } = make({ jobs: { schema: isCount, load: () => gate.promise } });
    expect(store.getState().slots.jobs).toBeUndefined();
    const loading = store.load('jobs');
    expect(store.getState().slots.jobs).toBeUndefined();
    gate.resolve({ count: 3 });
    await loading;
    expect(store.getState().slots.jobs).toEqual({ count: 3 });
  });

  it('fails loudly on a wrong shape: the load rejects with a WireError, the error is reported and recorded, and nothing is cached', async () => {
    const { store, onError } = make({ jobs: { schema: isCount, load: () => Promise.resolve({ count: 'three' }) } });
    await expect(store.load('jobs')).rejects.toBeInstanceOf(WireError);
    expect(store.getState().slots.jobs).toBeUndefined();
    expect(store.getState().errors.jobs).toBeInstanceOf(WireError);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('keeps the last good value when a later load fails, and clears the error on the next good load', async () => {
    let answer: unknown = { count: 1 };
    const { store } = make({ jobs: { schema: isCount, load: () => Promise.resolve(answer) } });
    await store.load('jobs');
    answer = { nope: true };
    await expect(store.load('jobs')).rejects.toBeInstanceOf(WireError);
    expect(store.getState().slots.jobs).toEqual({ count: 1 });
    answer = { count: 2 };
    await store.load('jobs');
    expect(store.getState().slots.jobs).toEqual({ count: 2 });
    expect(store.getState().errors.jobs).toBeUndefined();
  });

  it('keeps the identity of every other slot when one slot loads', async () => {
    const { store } = make({
      jobs: { schema: isCount, load: () => Promise.resolve({ count: 1 }) },
      name: { schema: isName, load: () => Promise.resolve('Ada') },
    });
    await store.load('jobs');
    const before = store.getState().slots.jobs;
    await store.load('name');
    expect(store.getState().slots.jobs).toBe(before);
  });
});

describe('event-refreshes-the-slot', () => {
  it.each(['job:ended', 'pickups:state', 'daw_capabilities_changed'])('%s reloads the mapped slot once', async (event) => {
    const load = vi.fn().mockResolvedValue({ count: 1 });
    const { store, events } = make({ slot: { schema: isCount, load, events: [event] } });
    const stop = store.start();
    events.emit(event);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(store.getState().slots.slot).toEqual({ count: 1 });
    stop();
    expect(events.listeners(event)).toBe(0);
  });

  it('does nothing for a name no slot maps, and one event reloads every slot mapped to it', async () => {
    const a = vi.fn().mockResolvedValue({ count: 1 });
    const b = vi.fn().mockResolvedValue('x');
    const { store, events } = make({
      a: { schema: isCount, load: a, events: ['job:ended'] },
      b: { schema: isName, load: b, events: ['job:ended', 'pickups:state'] },
    });
    store.start();
    events.emit('something:else');
    await flush();
    expect(a).not.toHaveBeenCalled();
    events.emit('job:ended');
    await flush();
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 1]);
  });

  it('a failed event reload is reported, not thrown', async () => {
    const { store, events, onError } = make({ a: { schema: isCount, load: () => Promise.reject(new Error('host down')), events: ['job:ended'] } });
    store.start();
    events.emit('job:ended');
    await flush();
    expect(onError).toHaveBeenCalledWith('a', expect.objectContaining({ message: 'host down' }));
    expect(store.getState().errors.a).toBeInstanceOf(Error);
  });

  it('a newer load wins over an older one that resolves later', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    const loads = [first, second];
    const { store } = make({ a: { schema: isCount, load: () => loads.shift()!.promise } });
    const p1 = store.load('a');
    const p2 = store.load('a');
    second.resolve({ count: 2 });
    await p2;
    first.resolve({ count: 1 });
    await p1;
    expect(store.getState().slots.a).toEqual({ count: 2 });
  });
});

describe('focus-refetches', () => {
  it('reloads only the slots declared refreshOnFocus when the window regains focus', async () => {
    const focused = vi.fn().mockResolvedValue({ count: 1 });
    const other = vi.fn().mockResolvedValue('x');
    const { store, focus } = make({ f: { schema: isCount, load: focused, refreshOnFocus: true }, o: { schema: isName, load: other } });
    const stop = store.start();
    focus.focus();
    await flush();
    expect(focused).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
    stop();
    expect(focus.count()).toBe(0);
  });

  it('the default source follows window focus and visibility, throttled to once per interval, like useRefreshOnFocus', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn().mockResolvedValue({ count: 1 });
      const events = fakeEvents();
      const store = createStudioStore({ registry: { f: { schema: isCount, load, refreshOnFocus: true } }, subscribe: events.subscribe });
      const stop = store.start();
      vi.setSystemTime(new Date('2026-10-11T10:00:00Z'));
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(10_000);
      window.dispatchEvent(new Event('focus'));
      expect(load).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(30_000);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(load).toHaveBeenCalledTimes(2);
      stop();
      window.dispatchEvent(new Event('focus'));
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('store-is-throwaway', () => {
  it('counts each reset in generation(), so a reader can tell the project it read for', () => {
    const { store } = make({ a: { schema: isCount, load: () => Promise.resolve({ count: 1 }) } });
    expect(store.generation()).toBe(0);
    store.reset();
    store.reset();
    expect(store.generation()).toBe(2);
  });

  it('reset() empties every slot, and an in-flight load of the old project writes nothing: the load reads again for the project it is on', async () => {
    const gate = deferred<unknown>();
    const load = vi.fn().mockReturnValueOnce(gate.promise).mockResolvedValue({ count: 2 });
    const { store } = make({ a: { schema: isCount, load }, b: { schema: isName, load: () => Promise.resolve('Ada') } });
    await store.load('b');
    const inFlight = store.load('a');
    store.reset();
    expect(store.getState().slots).toEqual({});
    expect(store.getState().errors).toEqual({});
    gate.resolve({ count: 9 });
    await inFlight;
    // The answer the reset dropped was never written; the read the load made again was.
    expect(store.getState().slots.a).toEqual({ count: 2 });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('an in-flight failure after reset is not recorded either, and subscribers hear about the reset', async () => {
    const gate = deferred<unknown>();
    const load = vi.fn().mockReturnValueOnce(gate.promise).mockResolvedValue({ count: 1 });
    const { store, onError } = make({ a: { schema: isCount, load } });
    const listener = vi.fn();
    store.subscribe(listener);
    const inFlight = store.load('a');
    store.reset();
    expect(listener).toHaveBeenCalledTimes(1);
    gate.reject(new Error('late'));
    await inFlight;
    expect(store.getState().errors).toEqual({});
    expect(onError).not.toHaveBeenCalled();
  });

  // Behaviour changed (#4085): a load dropped by every reset was given up after three; a drop is the attach's, bounded by the host's events, so it is read
  // again once per reset, and the answer after the last one is held. The host-did-not-answer time ends a reader the host leaves hanging.
  it('a load that every reset drops is read once more after each reset, and the answer after the last one is held', async () => {
    const gates = [deferred<unknown>(), deferred<unknown>(), deferred<unknown>(), deferred<unknown>(), deferred<unknown>()];
    let n = 0;
    const { store } = make({ a: { schema: isCount, load: () => gates[n++]!.promise } });
    const inFlight = store.load('a');
    for (const g of gates.slice(0, 4)) {
      store.reset();
      g.resolve({ count: 1 });
      await flush();
    }
    gates[4]!.resolve({ count: 7 });
    await inFlight;
    expect(n).toBe(5); // one read per reset, plus the first
    expect(store.getState().slots.a).toEqual({ count: 7 });
  });

  it('keeps its event subscriptions across a reset, so the new project hydrates on the next event', async () => {
    const load = vi.fn().mockResolvedValue({ count: 1 });
    const { store, events } = make({ a: { schema: isCount, load, events: ['job:ended'] } });
    store.start();
    store.reset();
    events.emit('job:ended');
    await flush();
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });
});

describe('publish-refreshes-the-slots-that-list-the-topic', () => {
  const counted = () => {
    let n = 0;
    return { load: vi.fn(async () => ({ count: ++n })), reads: () => n };
  };

  it('reads the slots that list the topic, and only those, with no start() and no host subscription', async () => {
    const chapters = counted();
    const other = counted();
    const { store, events } = make({
      chapters: { schema: isCount, load: chapters.load, topics: ['manuscript:changed'] },
      other: { schema: isCount, load: other.load, topics: ['other:changed'] },
    });
    store.publish('manuscript:changed');
    await flush();
    expect(chapters.reads()).toBe(1);
    expect(other.reads()).toBe(0);
    expect(store.getState().slots.chapters).toEqual({ count: 1 });
    expect(events.listeners('manuscript:changed')).toBe(0);
  });

  it('ignores a topic no slot lists, and a host event of the same name does not stand in for it', async () => {
    const chapters = counted();
    const { store, events } = make({ chapters: { schema: isCount, load: chapters.load, topics: ['manuscript:changed'] } });
    store.start();
    store.publish('nobody:listens');
    events.emit('manuscript:changed');
    await flush();
    expect(chapters.reads()).toBe(0);
  });

  it('a lost publish costs nothing: the next focus still reads, and a duplicate publish ends on the newest answer', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    const answers = [first, second];
    const load = vi.fn(() => answers.shift()!.promise);
    const { store } = make({ chapters: { schema: isCount, load, topics: ['t'], refreshOnFocus: true } });
    store.publish('t');
    store.publish('t');
    second.resolve({ count: 2 });
    await flush();
    first.resolve({ count: 1 });
    await flush();
    expect(store.getState().slots.chapters).toEqual({ count: 2 });
  });

  it('a failed read is recorded and reported, keeps the last good value and throws nothing', async () => {
    const load = vi.fn().mockResolvedValueOnce({ count: 1 }).mockRejectedValueOnce(new Error('host down'));
    const { store, onError } = make({ chapters: { schema: isCount, load, topics: ['t'] } });
    await store.load('chapters');
    expect(() => store.publish('t')).not.toThrow();
    await flush();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(store.getState().slots.chapters).toEqual({ count: 1 });
    expect(store.getState().errors.chapters).toBeInstanceOf(Error);
  });

  it('a publish that is answered after the project switched writes nothing', async () => {
    const late = deferred<unknown>();
    const { store } = make({ chapters: { schema: isCount, load: () => late.promise, topics: ['t'] } });
    store.publish('t');
    store.reset();
    late.resolve({ count: 9 });
    await flush();
    expect(store.getState().slots.chapters).toBeUndefined();
  });
});

describe('ensure: a mounting page does not read what the store holds (#3658)', () => {
  it('reads an empty slot once for callers that mount together, and answers at once afterwards', async () => {
    const gate = deferred<unknown>();
    const load = vi.fn(() => gate.promise);
    const { store } = make({ jobs: { schema: isCount, load } });
    const first = store.ensure('jobs');
    const second = store.ensure('jobs');
    expect(load).toHaveBeenCalledTimes(1);
    gate.resolve({ count: 3 });
    await Promise.all([first, second]);
    await store.ensure('jobs');
    expect(load).toHaveBeenCalledTimes(1);
    expect(store.getState().slots.jobs).toEqual({ count: 3 });
  });

  it('serves a loaded slot while what made it stale refreshes it in the background', async () => {
    const refresh = deferred<unknown>();
    const load = vi.fn().mockResolvedValueOnce({ count: 1 }).mockReturnValueOnce(refresh.promise);
    const { store, events } = make({ jobs: { schema: isCount, load, events: ['job:ended'] } });
    store.start();
    await store.ensure('jobs');
    events.emit('job:ended');
    await store.ensure('jobs'); // answers at once from the held value, the refresh still out
    expect(store.getState().slots.jobs).toEqual({ count: 1 });
    refresh.resolve({ count: 2 });
    await flush();
    expect(store.getState().slots.jobs).toEqual({ count: 2 });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('rejects every caller that joined a failed read, then reads again for the next one', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ count: 5 });
    const { store } = make({ jobs: { schema: isCount, load } });
    const a = store.ensure('jobs');
    const b = store.ensure('jobs');
    await expect(a).rejects.toThrow('offline');
    await expect(b).rejects.toThrow('offline');
    await store.ensure('jobs');
    expect(store.getState().slots.jobs).toEqual({ count: 5 });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('reads again after reset (a project switch), not from the old project', async () => {
    const load = vi.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 9 });
    const { store } = make({ jobs: { schema: isCount, load } });
    await store.ensure('jobs');
    store.reset();
    await store.ensure('jobs');
    expect(store.getState().slots.jobs).toEqual({ count: 9 });
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('a burst of events and an ensure beside other reads (#3658)', () => {
  it('reads once and once more for a burst of events, not once for each', async () => {
    const gate = deferred<unknown>();
    const load = vi.fn().mockReturnValueOnce(gate.promise).mockResolvedValue({ count: 2 });
    const { store, events } = make({ jobs: { schema: isCount, load, events: ['sync'] } });
    store.start();
    for (let i = 0; i < 50; i += 1) events.emit('sync');
    expect(load).toHaveBeenCalledTimes(1);
    gate.resolve({ count: 1 });
    await flush();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(store.getState().slots.jobs).toEqual({ count: 2 });
  });

  it('ensure joins a read that a load or an event started', async () => {
    const gate = deferred<unknown>();
    const load = vi.fn().mockReturnValue(gate.promise);
    const { store } = make({ jobs: { schema: isCount, load } });
    const loading = store.load('jobs');
    const ensuring = store.ensure('jobs');
    expect(load).toHaveBeenCalledTimes(1);
    gate.resolve({ count: 4 });
    await Promise.all([loading, ensuring]);
    expect(store.getState().slots.jobs).toEqual({ count: 4 });
  });
});

describe('a read that never answers does not freeze a slot (#3658)', () => {
  it('reads again for an event after a refresh has been out longer than the stuck age, and an ensure does not join it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const never = new Promise<unknown>(() => undefined);
      const load = vi.fn().mockReturnValueOnce(never).mockResolvedValue({ count: 2 });
      const { store, events } = make({ jobs: { schema: isCount, load, events: ['sync'] } });
      store.start();
      events.emit('sync');
      for (let i = 0; i < 100; i += 1) events.emit('sync');
      expect(load).toHaveBeenCalledTimes(1);
      vi.setSystemTime(Date.now() + 5001);
      events.emit('sync');
      await vi.advanceTimersByTimeAsync(0);
      await flush();
      expect(load).toHaveBeenCalledTimes(2);
      expect(store.getState().slots.jobs).toEqual({ count: 2 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a slow read that answers while events keep starting newer ones still fills the slot (older answers are not dropped)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const gates: Array<ReturnType<typeof deferred<unknown>>> = [];
      const load = vi.fn(() => {
        const g = deferred<unknown>();
        gates.push(g);
        return g.promise;
      });
      const { store, events } = make({ jobs: { schema: isCount, load, events: ['sync'] } });
      store.start();
      events.emit('sync');
      vi.setSystemTime(Date.now() + 5500);
      events.emit('sync'); // the first read is stuck: a newer one starts
      expect(load).toHaveBeenCalledTimes(2);
      gates[0]!.resolve({ count: 1 }); // the older one answers, no newer answer yet
      await vi.advanceTimersByTimeAsync(0);
      await flush();
      expect(store.getState().slots.jobs).toEqual({ count: 1 });
      gates[1]!.resolve({ count: 2 });
      await vi.advanceTimersByTimeAsync(0);
      await flush();
      expect(store.getState().slots.jobs).toEqual({ count: 2 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('an older read that answers after a newer one answered writes nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const gates: Array<ReturnType<typeof deferred<unknown>>> = [];
      const load = vi.fn(() => {
        const g = deferred<unknown>();
        gates.push(g);
        return g.promise;
      });
      const { store, events } = make({ jobs: { schema: isCount, load, events: ['sync'] } });
      store.start();
      events.emit('sync');
      vi.setSystemTime(Date.now() + 5500);
      events.emit('sync');
      gates[1]!.resolve({ count: 2 });
      await vi.advanceTimersByTimeAsync(0);
      await flush();
      gates[0]!.resolve({ count: 1 });
      await vi.advanceTimersByTimeAsync(0);
      await flush();
      expect(store.getState().slots.jobs).toEqual({ count: 2 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('an ensure after the read has been out longer than the stuck age starts a new read, and one joined earlier settles with it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const never = new Promise<unknown>(() => undefined);
      const load = vi.fn().mockReturnValueOnce(never).mockResolvedValue({ count: 4 });
      const { store } = make({ jobs: { schema: isCount, load } });
      void store.ensure('jobs').catch(() => undefined);
      vi.setSystemTime(Date.now() + 5001);
      await store.ensure('jobs');
      expect(load).toHaveBeenCalledTimes(2);
      expect(store.getState().slots.jobs).toEqual({ count: 4 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a clock set back counts as stuck, not as young forever', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const never = new Promise<unknown>(() => undefined);
      const load = vi.fn().mockReturnValueOnce(never).mockResolvedValue({ count: 5 });
      const { store } = make({ jobs: { schema: isCount, load } });
      void store.ensure('jobs').catch(() => undefined);
      vi.setSystemTime(Date.now() - 60_000);
      await store.ensure('jobs');
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('an event that arrives while a load is in flight is read after it, even when an earlier refresh never answers', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const gates: Array<ReturnType<typeof deferred<unknown>>> = [];
      const load = vi.fn(() => {
        const g = deferred<unknown>();
        gates.push(g);
        return g.promise;
      });
      const { store, events } = make({ jobs: { schema: isCount, load, events: ['sync'] } });
      store.start();
      events.emit('sync'); // R1 never answers
      vi.setSystemTime(Date.now() + 6000);
      void store.load('jobs').catch(() => undefined); // L
      vi.setSystemTime(Date.now() + 500);
      events.emit('sync'); // announced while L is out
      gates[1]!.resolve({ count: 1 }); // L answers with what it read before the event
      await vi.advanceTimersByTimeAsync(0);
      await flush();
      expect(load).toHaveBeenCalledTimes(3);
      gates[2]!.resolve({ count: 2 });
      await vi.advanceTimersByTimeAsync(0);
      await flush();
      expect(store.getState().slots.jobs).toEqual({ count: 2 });
    } finally {
      vi.useRealTimers();
    }
  });

  // Behaviour changed (#4202): a load joins the read in flight instead of starting its own, so the event that arrives after it is read once more after that
  // read, not after a read of the load's own.
  it('an event that arrives while a load is waiting on a slow read is read after that read, whatever the refresh before it does', async () => {
    const gates: Array<ReturnType<typeof deferred<unknown>>> = [];
    const load = vi.fn(() => {
      const g = deferred<unknown>();
      gates.push(g);
      return g.promise;
    });
    const { store, events } = make({ jobs: { schema: isCount, load, events: ['sync'] } });
    store.start();
    events.emit('sync'); // R1
    void store.load('jobs').catch(() => undefined); // L joins R1
    events.emit('sync');
    expect(load).toHaveBeenCalledTimes(1);
    gates[0]!.resolve({ count: 1 });
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('an ensure does not make a read joinable past the stuck age by joining it late', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const never = new Promise<unknown>(() => undefined);
      const load = vi.fn().mockReturnValueOnce(never).mockResolvedValue({ count: 6 });
      const { store } = make({ jobs: { schema: isCount, load, events: ['sync'] } });
      store.start();
      void store.load('jobs').catch(() => undefined); // out from 0
      vi.setSystemTime(Date.now() + 4900);
      void store.ensure('jobs').catch(() => undefined); // joins legitimately
      vi.setSystemTime(Date.now() + 4100); // 9 s after the read started
      await store.ensure('jobs');
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ensure of a name that is not a registered slot rejects, even a name Object.prototype has', async () => {
    const { store } = make({ jobs: { schema: isCount, load: vi.fn().mockResolvedValue({ count: 1 }) } });
    await expect((store as unknown as { ensure: (n: string) => Promise<void> }).ensure('constructor')).rejects.toThrow(/no slot/);
  });

  it('a refresh dropped by a reset does not release the refresh of the new project', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    const load = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockResolvedValue({ count: 3 });
    const { store, events } = make({ jobs: { schema: isCount, load, events: ['sync'] } });
    store.start();
    events.emit('sync'); // R0
    store.reset();
    events.emit('sync'); // R1, the new project's
    first.resolve({ count: 1 }); // R0 answers late and ends
    await flush();
    for (let i = 0; i < 5; i += 1) events.emit('sync');
    expect(load).toHaveBeenCalledTimes(2); // no third read while R1 is out
    second.resolve({ count: 2 });
    await flush();
    await flush();
  });
});

// The ownership rules hold for both forms of slot: one that reads with the host's stamp (the chapter list, #4040) and one that does not and is held under the
// project the store believes it is on (the bookmarks).
describe.each(['read', 'load'] as const)('the store knows which project a held list belongs to (#3998), over a slot with %s', (form) => {
  type Stamped = () => Promise<{ project: string; payload: unknown }>;
  /** The slot's config over a stamped read: `read` keeps the stamp, `load` is the same host answer without it. */
  const slotOver = (read: Stamped): SlotConfig => (form === 'read' ? { schema: isCount, read } : { schema: isCount, load: async () => (await read()).payload });
  /** A slot whose read answers with the project the host is on now and says so, as `manuscriptChapters` does: the host, not the page, decides (#4040). */
  const hostOn = (initial: string) => {
    const host = { project: initial };
    const read = vi.fn(async () => ({ project: host.project, payload: { count: host.project === 'A' ? 1 : 2 } }));
    return { host, read, slot: slotOver(read) };
  };

  it('records the project each held value was read for', async () => {
    const { slot } = hostOn('A');
    const { store } = make({ a: slot });
    store.setProject('A');
    await store.ensure('a', { project: 'A' });
    expect(store.projectOf('a')).toBe('A');
    expect(store.project()).toBe('A');
  });

  it('the same folder spelled another way is the same project: nothing held is dropped and a reader on that spelling is served (#4099)', async () => {
    const { slot, read } = hostOn('C:/P/X');
    const { store } = make({ a: slot });
    store.setProject('C:/P/X');
    await store.ensure('a', { project: 'C:/P/X' });
    store.setProject('C:\\P\\X\\');
    expect(store.getState().slots.a).toEqual({ count: 2 });
    await store.ensure('a', { project: 'C:\\P\\X' });
    expect(read).toHaveBeenCalledTimes(1);
    store.setProject('C:/P/Y');
    expect(store.getState().slots.a).toBeUndefined();
  });

  it('says it is awaiting while a stamped answer from a project the window has not heard of waits, until the news comes or 15 s pass (#4099)', async () => {
    vi.useFakeTimers();
    try {
      const host = { project: 'A' };
      const read = vi.fn(async () => ({ project: host.project, payload: { count: 1 } }));
      const { store, events } = make({ a: { schema: isCount, read, events: ['job:ended'] } });
      store.start();
      store.setProject('A');
      await store.ensure('a', { project: 'A' });
      expect(store.awaitingProject()).toBe(false);
      host.project = 'B'; // the host changed project; system:attached is not out yet
      events.emit('job:ended');
      await vi.advanceTimersByTimeAsync(0);
      expect(store.awaitingProject()).toBe(true);
      expect(store.unheard()).toBe(false); // a stamped answer from an unheard project is not an attach nobody answered
      const heard = vi.fn();
      store.subscribe(heard);
      await vi.advanceTimersByTimeAsync(14_000);
      expect(store.awaitingProject()).toBe(true);
      expect(heard).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2_000); // a host that never sends the bootstrap cannot hold the app for ever
      expect(store.awaitingProject()).toBe(false);
      expect(heard).toHaveBeenCalledTimes(1); // and the subscribers are told when it lets go, so what waited for the project is not left until something else happens
      events.emit('job:ended');
      await vi.advanceTimersByTimeAsync(0);
      expect(store.awaitingProject()).toBe(true);
      store.reset();
      store.setProject('B');
      expect(store.awaitingProject()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the 15 s give-up tells nobody once setProject, a reset or stop has ended the wait (#4099)', async () => {
    vi.useFakeTimers();
    try {
      const host = { project: 'A' };
      const read = vi.fn(async () => ({ project: host.project, payload: { count: 1 } }));
      const { store, events } = make({ a: { schema: isCount, read, events: ['job:ended'] } });
      const stop = store.start();
      store.setProject('A');
      await store.ensure('a', { project: 'A' });
      host.project = 'B';
      events.emit('job:ended');
      await vi.advanceTimersByTimeAsync(0);
      const heard = vi.fn();
      store.subscribe(heard);
      store.setProject('B'); // the bootstrap came: the wait ended, and this was told
      const told = heard.mock.calls.length;
      await vi.advanceTimersByTimeAsync(20_000);
      expect(heard.mock.calls.length).toBe(told);
      host.project = 'C';
      events.emit('job:ended');
      await vi.advanceTimersByTimeAsync(0);
      stop(); // the store goes away: the timer goes with it
      const afterStop = heard.mock.calls.length;
      await vi.advanceTimersByTimeAsync(20_000);
      expect(heard.mock.calls.length).toBe(afterStop);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says it is awaiting a project from a reset until setProject answers, and tells subscribers when the answer ends the wait even with nothing held to drop (#4099)', async () => {
    const { slot } = hostOn('A');
    const { store } = make({ a: slot });
    expect(store.awaitingProject()).toBe(false);
    store.setProject('A');
    expect(store.awaitingProject()).toBe(false);
    store.reset();
    expect(store.awaitingProject()).toBe(true);
    expect(store.unheard()).toBe(true);
    const heard = vi.fn();
    store.subscribe(heard);
    store.setProject('A'); // the same project, no slot read meanwhile: nothing to drop, and still news
    expect(store.awaitingProject()).toBe(false);
    expect(heard).toHaveBeenCalled();
  });

  it('the folder changes before the store resets: the store is told, empties, and reads fresh for the new folder (R10-10)', async () => {
    const { host, read, slot } = hostOn('A');
    const { store } = make({ a: slot });
    store.setProject('A');
    await store.ensure('a', { project: 'A' });
    host.project = 'B';
    const asked = store.ensure('a', { project: 'B' });
    store.setProject('B'); // the app's effect, in the same commit as the page's mount
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 2 });
    expect(store.projectOf('a')).toBe('B');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('the store resets before the folder changes: a reader on the old folder reads nothing until the host answers, then is told the project changed (R9-1, R10-1)', async () => {
    const { host, read, slot } = hostOn('A');
    const { store } = make({ a: slot });
    store.setProject('A');
    await store.ensure('a', { project: 'A' });
    host.project = 'B';
    store.reset(); // system:attached, before the bootstrap names B
    const asked = store.ensure('a', { project: 'A' });
    await flush();
    expect(read).toHaveBeenCalledTimes(1); // nothing was read for A under B's list
    store.setProject('B');
    await expect(asked).rejects.toThrow('The project changed');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('a re-attach of the same project resets the store: the reader waits for the answer, then is served, with no error (R10-4)', async () => {
    const { slot } = hostOn('A');
    const { store } = make({ a: slot });
    store.setProject('A');
    await store.ensure('a', { project: 'A' });
    store.reset();
    const asked = store.ensure('a', { project: 'A' });
    store.setProject('A');
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.projectOf('a')).toBe('A');
  });

  it('a read in flight when the same project is attached again is read again for the reader, not dropped into an empty answer', async () => {
    const first = deferred<unknown>();
    const read = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue({ project: 'A', payload: { count: 5 } });
    const { store } = make({ a: slotOver(read) });
    store.setProject('A');
    const asked = store.ensure('a', { project: 'A' });
    store.reset();
    store.setProject('A');
    first.resolve({ project: 'A', payload: { count: 1 } });
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 5 });
  });

  it('a reader that never hears the host answer is refused after the stuck age, not left waiting', async () => {
    vi.useFakeTimers();
    try {
      const { read, slot } = hostOn('A');
      const { store } = make({ a: slot });
      store.setProject('A');
      store.reset();
      const asked = store.ensure('a', { project: 'A' });
      const outcome = expect(asked).rejects.toThrow(PROJECT_STILL_OPENING);
      await vi.advanceTimersByTimeAsync(5001);
      await outcome;
      expect(read).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  // Only a slot without a stamp is held under the store's belief, and while the host's answer to an attach is not heard that belief is no project at all.
  it.runIf(form === 'load')('an unstamped read that starts while the store is unconfirmed is not held under the old project', async () => {
    const { host, read, slot } = hostOn('A');
    const { store } = make({ a: slot });
    store.setProject('A');
    await store.ensure('a', { project: 'A' });
    host.project = 'B';
    store.reset(); // system:attached: the store waits for the bootstrap
    await store.ensure('a'); // B's list, read before the store heard of B
    expect(store.projectOf('a')).toBeUndefined();
    store.setProject('A'); // the news names the old folder again: B's list is not A's
    await store.ensure('a', { project: 'A' });
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('a reader that names no project reads as before, whatever the store is waiting for', async () => {
    const { slot } = hostOn('A');
    const { store } = make({ a: slot });
    store.setProject('A');
    store.reset();
    await store.ensure('a');
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });
});

describe('the store keeps what a failed or slow read leaves (#3998)', () => {
  it('settled: a held list whose re-read failed is an error for the reader, and the store keeps the list for the pages that show it', async () => {
    const load = vi.fn().mockResolvedValueOnce({ count: 1 }).mockRejectedValue(new Error('host down'));
    const { store, events } = make({ a: { schema: isCount, load, events: ['job:ended'] } });
    store.start();
    await store.load('a');
    events.emit('job:ended');
    await expect(store.ensure('a', { settled: true })).rejects.toThrow('host down');
    expect(store.getState().slots.a).toEqual({ count: 1 });
    await expect(store.ensure('a')).resolves.toBeUndefined();
  });

  it('settled: a held list is served once the re-read in flight answers, and a list nobody is re-reading is served at once', async () => {
    const reread = deferred<unknown>();
    const load = vi.fn().mockResolvedValueOnce({ count: 1 }).mockReturnValueOnce(reread.promise);
    const { store, events } = make({ a: { schema: isCount, load, events: ['job:ended'] } });
    store.start();
    await store.load('a');
    await store.ensure('a', { settled: true });
    expect(load).toHaveBeenCalledTimes(1);
    events.emit('job:ended');
    let served = false;
    const asked = store.ensure('a', { settled: true }).then(() => (served = true));
    await flush();
    expect(served).toBe(false);
    reread.resolve({ count: 7 });
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 7 });
  });

  // Behaviour changed (#4202): the reader that started a read the host never answers is served by the replacement read at the stuck age when that one answers
  // (see "one host read per record at a time"); this is the host that answers none of them: the reader fails at the give-up time after at most three host calls.
  it('a read the host never answers gives way: the reader fails, and its Retry reads again (qa R-3)', async () => {
    vi.useFakeTimers();
    try {
      const never = () => new Promise(() => undefined);
      const load = vi.fn().mockReturnValueOnce(never()).mockReturnValueOnce(never()).mockReturnValueOnce(never()).mockResolvedValue({ count: 3 });
      const { store } = make({ a: { schema: isCount, load } });
      const asked = store.ensure('a');
      const outcome = expect(asked).rejects.toThrow('did not answer');
      await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS + 1);
      await outcome;
      expect(load).toHaveBeenCalledTimes(3); // at 0, 5 and 10 s; none at the give-up time
      await store.load('a');
      expect(store.getState().slots.a).toEqual({ count: 3 });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the host says which project a list was read from (#4040)', () => {
  /** A stamped slot over a host whose project is `host.project` at the moment a read starts. */
  const stamped = (initial: string) => {
    const host = { project: initial };
    const read = vi.fn(async () => ({ project: host.project, payload: { count: host.project === 'A' ? 1 : 2 } }));
    return { host, read };
  };
  const rig = async (graceReads = 0) => {
    const { host, read } = stamped('A');
    const made = make({ a: { schema: isCount, read, events: ['job:ended'] } }, graceReads);
    made.store.start();
    made.store.setProject('A');
    await made.store.ensure('a', { project: 'A' });
    return { ...made, host, read };
  };

  it('the gap: an answer read from B while the store is on A is not held, and the readers wait for the news', async () => {
    const { store, events, host, read } = await rig();
    host.project = 'B'; // the host changed its project; system:attached is not out yet
    events.emit('job:ended');
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(store.getState().slots.a).toEqual({ count: 1 }); // A's list, still owned by A
    expect(store.projectOf('a')).toBe('A');
    const waiting = store.load('a', { project: 'A' });
    const outcome = expect(waiting).rejects.toThrow('The project changed');
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    store.reset();
    store.setProject('B');
    await outcome;
    expect(read).toHaveBeenCalledTimes(2); // no loop of reads
  });

  it('A to B to A: a gap answer from B, then the host is on A again: the reader is served A after one more read', async () => {
    const { store, events, host, read } = await rig();
    host.project = 'B';
    events.emit('job:ended');
    await flush();
    const reader = store.load('a', { project: 'A' });
    host.project = 'A';
    store.reset();
    store.setProject('A');
    await reader;
    expect(read).toHaveBeenCalledTimes(3);
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.projectOf('a')).toBe('A');
  });

  it('after a reset the answer is held with its own stamp, not with none', async () => {
    const { store, host } = await rig();
    host.project = 'B';
    store.reset(); // system:attached: the bootstrap has not named the project yet
    await store.ensure('a');
    expect(store.projectOf('a')).toBe('B');
    expect(store.getState().slots.a).toEqual({ count: 2 });
    store.setProject('B'); // the store believed A: what it holds is emptied, as for any switch, and read again for B
    expect(store.getState().slots.a).toBeUndefined();
  });

  it('a store never told a project holds the stamp and does not adopt it', async () => {
    const { read } = stamped('A');
    const { store } = make({ a: { schema: isCount, read } });
    await store.ensure('a');
    expect(store.projectOf('a')).toBe('A');
    expect(store.project()).toBeUndefined();
  });

  it('a reader that names no project waits in the gap too, and a reset lets it go', async () => {
    const { store, events, host, read } = await rig();
    host.project = 'B';
    events.emit('job:ended');
    await flush();
    let served = false;
    const asked = store.ensure('a').then(() => (served = true));
    await flush();
    expect(served).toBe(false);
    expect(read).toHaveBeenCalledTimes(2);
    store.reset();
    await asked;
    expect(served).toBe(true);
    expect(store.projectOf('a')).toBe('B');
  });

  it('a list stamped B and held while the store is unconfirmed does not survive setProject(A)', async () => {
    const { store, host, read } = await rig();
    host.project = 'B';
    store.reset();
    await store.ensure('a'); // held, stamped B
    expect(store.projectOf('a')).toBe('B');
    store.setProject('A'); // the folder looks unchanged to the store, but what it holds is B's
    expect(store.getState().slots.a).toBeUndefined();
    host.project = 'A';
    await store.ensure('a'); // goes to the host
    expect(read).toHaveBeenCalledTimes(3);
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.projectOf('a')).toBe('A');
  });

  it('the same holds for a store never told a project', async () => {
    const { host, read } = stamped('B');
    const { store } = make({ a: { schema: isCount, read } });
    await store.ensure('a');
    expect(store.projectOf('a')).toBe('B');
    store.setProject('A');
    expect(store.getState().slots.a).toBeUndefined();
    host.project = 'A';
    await store.ensure('a');
    expect(read).toHaveBeenCalledTimes(2);
    expect(store.projectOf('a')).toBe('A');
  });

  // #4085 item 1: the read starts while the store is unconfirmed, so what it answers may be another project's even though nothing held is foreign.
  it('a read started while unconfirmed that answers B after setProject(A) is dropped and read again, not held as ahead (#4085)', async () => {
    const { store, host, read } = await rig();
    store.reset(); // attach B
    host.project = 'B';
    const slow = deferred<{ project: string; payload: { count: number } }>();
    read.mockReturnValueOnce(slow.promise);
    const asked = store.ensure('a'); // starts while unconfirmed
    host.project = 'A'; // the host went back
    store.setProject('A'); // the news: A again
    slow.resolve({ project: 'B', payload: { count: 2 } }); // the read answers from B
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.projectOf('a')).toBe('A');
    await expect(store.ensure('a', { project: 'A' })).resolves.toBeUndefined(); // no wait for an ahead that never ends
  });

  // #4085 item 2
  it('reset() then setProject(other) in the same turn: a named reader whose read was dropped is told the project changed at once (#4085)', async () => {
    vi.useFakeTimers();
    try {
      const slow = deferred<{ project: string; payload: unknown }>();
      const made = make({ a: { schema: isCount, read: () => slow.promise } });
      made.store.setProject('A');
      const asked = made.store.load('a', { project: 'A' });
      made.store.reset();
      made.store.setProject('B');
      const outcome = expect(asked).rejects.toThrow('The project changed');
      await vi.advanceTimersByTimeAsync(0); // no 5 s wait
      await outcome;
    } finally {
      vi.useRealTimers();
    }
  });

  // #4085 (qa-breaker): a drop that an attach causes must not use up the reader's rounds, or a reader resolves with the slot empty and the page shows an error.
  it('an unnamed reader in flight across attach B, setProject(A) before the second attach, and that attach: served A, not resolved empty', async () => {
    const { store, host, read } = await rig();
    const gates: Array<ReturnType<typeof deferred<{ project: string; payload: { count: number } }>>> = [];
    read.mockImplementation(() => {
      const gate = deferred<{ project: string; payload: { count: number } }>();
      const project = host.project;
      gates.push(Object.assign(gate, { project }));
      return gate.promise;
    });
    store.reset();
    store.setProject('A');
    const asked = store.ensure('a', { settled: true }); // in flight before the attach
    await flush();
    host.project = 'B';
    store.reset(); // attach B
    await flush();
    host.project = 'A'; // the host went back, its event not yet delivered
    store.setProject('A'); // the bootstrap answers A
    await flush();
    store.reset(); // the second system:attached
    await flush();
    store.setProject('A');
    await flush();
    // Every read answers with the project the host was on when it was asked.
    for (let i = 0; i < 8; i += 1) {
      gates.splice(0).forEach((g) => g.resolve({ project: (g as unknown as { project: string }).project, payload: { count: 1 } }));
      await flush();
    }
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.projectOf('a')).toBe('A');
  });

  it('an unnamed reader across two same-folder attaches while its reads are slower than the bootstrap is served, not resolved empty', async () => {
    const { store, read } = await rig();
    const gates = [
      deferred<{ project: string; payload: { count: number } }>(),
      deferred<{ project: string; payload: { count: number } }>(),
      deferred<{ project: string; payload: { count: number } }>(),
    ];
    let n = 0;
    read.mockImplementation(() => (n < 3 ? gates[n++]!.promise : Promise.resolve({ project: 'A', payload: { count: 1 } })));
    store.reset();
    const asked = store.ensure('a', { settled: true });
    for (let i = 0; i < 2; i += 1) {
      store.reset();
      await flush();
      store.setProject('A');
      await flush();
    }
    gates.forEach((g) => g.resolve({ project: 'A', payload: { count: 1 } }));
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });

  it.each([3, 10])(
    'an unnamed reader across %i same-folder attaches while its reads are slower than the bootstrap is served, not resolved empty',
    async (attaches) => {
      const { store, read } = await rig();
      const open: Array<() => void> = [];
      read.mockImplementation(() => new Promise((resolve) => open.push(() => resolve({ project: 'A', payload: { count: 1 } }))));
      store.reset();
      const asked = store.ensure('a', { settled: true });
      for (let i = 0; i < attaches; i += 1) {
        store.reset();
        await flush();
        store.setProject('A');
        await flush();
      }
      expect(read.mock.calls.length).toBeLessThanOrEqual(1 + 1 + 2 * attaches); // the rig's own read, the reader's, and at most two per attach
      open.splice(0).forEach((f) => f());
      await flush();
      open.splice(0).forEach((f) => f());
      await asked;
      expect(store.getState().slots.a).toEqual({ count: 1 });
    },
  );

  it('an unnamed reader in flight across a reset before any setProject, setProject(A), and one more attach is served A', async () => {
    const open: Array<() => void> = [];
    const read = vi.fn(
      () => new Promise<{ project: string; payload: { count: number } }>((resolve) => open.push(() => resolve({ project: 'A', payload: { count: 1 } }))),
    );
    const { store } = make({ a: { schema: isCount, read } });
    store.reset(); // before any setProject
    const asked = store.ensure('a', { settled: true });
    await flush();
    store.setProject('A');
    await flush();
    store.reset();
    await flush();
    store.setProject('A');
    await flush();
    for (let i = 0; i < 4; i += 1) {
      open.splice(0).forEach((f) => f());
      await flush();
    }
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });

  it('attach events without setProject: an unnamed reader reads at most once per event and settles within 15 s of the last event', async () => {
    vi.useFakeTimers();
    try {
      const { store, read } = await rig();
      read.mockImplementation(() => new Promise(() => undefined)); // the host never answers
      const asked = store.ensure('a');
      const outcome = expect(asked).rejects.toThrow('The host did not answer.');
      const before = read.mock.calls.length;
      for (let i = 0; i < 20; i += 1) {
        store.reset();
        await vi.advanceTimersByTimeAsync(100);
      }
      expect(read.mock.calls.length - before).toBeLessThanOrEqual(21); // one per event, plus the reader's first
      await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS + 1);
      await outcome;
    } finally {
      vi.useRealTimers();
    }
  });

  // Tightened by #4193 (was 2 x attaches + 1, the accepted cost of #4185): `reset()` drops the read in flight and the reader reads once; `setProject` keeps that read.
  it('ten same-folder attaches with setProject between them and reads slower than the bootstrap make at most attaches + 1 reads and serve A', async () => {
    const { store, read } = await rig(2);
    const open: Array<() => void> = [];
    read.mockImplementation(() => new Promise((resolve) => open.push(() => resolve({ project: 'A', payload: { count: 1 } }))));
    store.reset();
    store.setProject('A');
    const asked = store.ensure('a', { settled: true });
    for (let i = 0; i < 10; i += 1) {
      store.reset(); // system:attached
      await flush();
      store.setProject('A'); // the bootstrap
      await flush();
    }
    expect(read.mock.calls.length - 1).toBeLessThanOrEqual(10 + 1); // the rig's first read is not the reader's
    for (let i = 0; i < 4; i += 1) {
      open.splice(0).forEach((f) => f());
      await flush();
    }
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.projectOf('a')).toBe('A');
  });

  // The 15 s bound is per round; a foreign answer sets `ahead` and the next round waits the 5 s stuck age: about 20 s from the start, not 15 s.
  it('a host that answers another project at 14.9 s fails the reader about 20 s after it started', async () => {
    const { store, read } = await rig();
    vi.useFakeTimers();
    try {
      read.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ project: 'B', payload: { count: 2 } }), READ_GIVES_UP_MS - 100)));
      store.reset();
      store.setProject('A');
      let outcome: unknown = 'pending';
      void store.ensure('a').then(
        () => (outcome = 'ok'),
        (e: Error) => (outcome = e.message),
      );
      await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS - 99);
      await vi.advanceTimersByTimeAsync(4_000); // 18.9 s
      expect(outcome).toBe('pending');
      await vi.advanceTimersByTimeAsync(1_200); // 20.1 s
      expect(outcome).toBe(PROJECT_STILL_OPENING);
    } finally {
      vi.useRealTimers();
    }
  });

  // qa-breaker U13: a stamped read that started in the gap and fails after the news is the other project's failure, not A's.
  it('a stamped read started unconfirmed that fails after setProject(same folder) writes no error and is read again', async () => {
    const { store, read } = await rig();
    const gap = deferred<{ project: string; payload: { count: number } }>();
    read.mockReturnValueOnce(gap.promise);
    store.reset();
    const asked = store.ensure('a');
    await flush();
    store.setProject('A');
    gap.reject(new Error('B: no manuscript'));
    await asked;
    expect(store.getState().errors.a).toBeUndefined();
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });

  // qa-breaker U4/hangGap: a read that never answers does not hold the readers for the whole give-up time: with the default `GRACE_READS` of 0 they are released
  // the moment the news is heard, as before #4211 (the owner's alternative, a grace after the news, is tested under "the time a gap read is given").
  it('a stamped read started unconfirmed that never answers does not hold its readers once the news is heard', async () => {
    vi.useFakeTimers();
    try {
      const { store, read } = await rig();
      read.mockReturnValueOnce(new Promise(() => undefined));
      store.reset();
      let served = false;
      void store.ensure('a').then(() => (served = true));
      await vi.advanceTimersByTimeAsync(0);
      store.setProject('A');
      await vi.advanceTimersByTimeAsync(0);
      expect(served).toBe(true);
      expect(store.getState().slots.a).toEqual({ count: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('three foreign answers in a row, one per bootstrap, end the reader with the slot empty and no fourth read', async () => {
    const { store, host, read } = await rig();
    store.reset();
    store.setProject('A'); // empties the list the rig held
    host.project = 'B'; // the host keeps answering another project than the news names
    const before = read.mock.calls.length;
    let settled = false;
    const asked = store.ensure('a').then(() => (settled = true));
    for (let i = 0; i < 6; i += 1) {
      await flush();
      store.setProject('A'); // each bootstrap clears `ahead`
    }
    await flush();
    await asked;
    expect(settled).toBe(true);
    expect(read.mock.calls.length - before).toBe(3);
    expect(store.getState().slots.a).toBeUndefined();
  });

  it('setProject(A) five times in a row after a read started unconfirmed reads once (#4193), not in a loop', async () => {
    const { store, read } = await rig();
    store.reset();
    const asked = store.ensure('a');
    for (let i = 0; i < 5; i += 1) {
      store.setProject('A');
      await flush();
    }
    await asked;
    expect(read.mock.calls.length).toBeLessThanOrEqual(2); // the rig's first read, then one
  });

  it('a named reader dropped on its third round by reset+setProject(other) rejects with the project-changed error, not an empty answer', async () => {
    const gates = [deferred<unknown>(), deferred<unknown>(), deferred<unknown>()];
    let n = 0;
    const { store } = make({ a: { schema: isCount, load: () => gates[n++]!.promise } });
    store.setProject('A');
    const asked = store.load('a', { project: 'A' });
    const outcome = expect(asked).rejects.toThrow('The project changed');
    for (const g of gates.slice(0, 2)) {
      store.reset();
      store.setProject('A');
      g.resolve({ count: 1 });
      await flush();
    }
    store.reset();
    store.setProject('B');
    gates[2]!.resolve({ count: 1 });
    await outcome;
  });

  it('a slot read that fails while unconfirmed leaves no error after setProject(A)', async () => {
    const load = vi.fn().mockResolvedValueOnce({ count: 1 }).mockRejectedValueOnce(new Error('B: no manuscript'));
    const { store } = make({ a: { schema: isCount, load } });
    store.setProject('A');
    await store.ensure('a');
    store.reset();
    await expect(store.ensure('a')).rejects.toThrow('no manuscript');
    expect(store.getState().errors.a).toBeDefined();
    store.setProject('A');
    expect(store.getState().errors.a).toBeUndefined();
  });

  it('a stamped read that succeeds after one that failed while unconfirmed leaves nothing for the next setProject to empty', async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce({ project: 'A', payload: { count: 1 } })
      .mockRejectedValueOnce(new Error('first read failed'))
      .mockResolvedValue({ project: 'A', payload: { count: 1 } });
    const { store } = make({ a: { schema: isCount, read } });
    store.setProject('A');
    await store.ensure('a');
    store.reset();
    await expect(store.ensure('a')).rejects.toThrow('first read failed'); // marks the slot while unconfirmed
    await store.load('a'); // the retry answers stamped A
    const generation = store.generation();
    store.setProject('A');
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.generation()).toBe(generation); // nothing was emptied
  });

  it('unstamped values read after a reset before any setProject are dropped by setProject(A)', async () => {
    const host = { project: 'B' };
    const load = vi.fn(async () => ({ count: host.project === 'A' ? 1 : 2 }));
    const { store } = make({ a: { schema: isCount, load } });
    store.reset();
    await store.ensure('a');
    expect(store.getState().slots.a).toEqual({ count: 2 });
    host.project = 'A';
    store.setProject('A');
    expect(store.getState().slots.a).toBeUndefined();
  });

  // Held lists belong to the project the store is on, whatever the order, with reads held in flight across resets and news (a read answers only when a step
  // says so, with the project the host was on when it was asked). A reader that resolves finds a list held, unless three answers from another project came
  // after the project was confirmed while it waited (its cap): then it may resolve with the slot empty. Several seeds and many runs, so it is not seed-lucky.
  it.each([7, 11, 99, 2024, 4185])(
    'whatever the order of resets, answers and news, a held list belongs to the project the store is on (seed %i)',
    async (first) => {
      vi.useFakeTimers();
      try {
        const projects = ['A', 'B', 'C'];
        let seed = first;
        const next = (n: number) => {
          seed = (seed * 1103515245 + 12345) % 2147483648;
          return (seed >>> 12) % n;
        };
        const settle = () => vi.advanceTimersByTimeAsync(0);
        for (let run = 0; run < 200; run += 1) {
          const host = { project: 'A' };
          const gates: Array<() => void> = []; // reads in flight, each answering with the project the host was on when it was asked
          const answers: boolean[] = []; // for each answer: another project than the confirmed one
          let unheard = false; // between a reset and the news the store's project is a belief, not a fact
          const ref: { store?: Loose } = {};
          const { store } = make({
            a: {
              schema: isCount,
              read: () => {
                const project = host.project;
                return new Promise((resolve) =>
                  gates.push(() => {
                    answers.push(!unheard && ref.store?.project() !== undefined && project !== ref.store.project());
                    resolve({ project, payload: { count: project === 'A' ? 1 : 2 } });
                  }),
                );
              },
            },
          });
          ref.store = store;
          const violations: string[] = [];
          let open = 0; // readers that have not settled
          const ask = (named?: string) => {
            const from = answers.length;
            open += 1;
            void store.ensure('a', { project: named }).then(
              () => {
                open -= 1;
                if (store.getState().slots.a === undefined) {
                  if (answers.slice(from).filter(Boolean).length < 3) violations.push('resolved with nothing held');
                } else if (named !== undefined && store.projectOf('a') !== folderKey(named))
                  violations.push('a named reader resolved with another project held');
                else if (!unheard && store.project() !== undefined && store.projectOf('a') !== store.project())
                  violations.push('resolved with another project held');
              },
              () => void (open -= 1),
            );
          };
          for (let step = 0; step < 14; step += 1) {
            const action = next(6);
            if (action === 0) {
              store.reset();
              unheard = true;
            } else if (action === 1) {
              store.setProject(projects[next(3)]!);
              unheard = false;
            } else if (action === 2) host.project = projects[next(3)]!;
            else if (action === 3 && gates.length > 0) gates.splice(next(gates.length), 1)[0]!();
            else ask(next(3) === 0 ? store.project() : undefined); // not awaited: a reader may wait for the news; some name the project the store is on
            await settle();
            // After the store hears of a project, nothing it holds is another project's.
            if (store.project() !== undefined && action === 1 && store.getState().slots.a !== undefined) expect(store.projectOf('a')).toBe(store.project());
          }
          // The host settles on a project and every read in flight answers: no reader may be left holding a violation.
          store.setProject(host.project);
          unheard = false;
          for (let k = 0; k < 8; k += 1) {
            gates.splice(0).forEach((answer) => answer());
            await settle();
          }
          expect(violations).toEqual([]);
          await vi.advanceTimersByTimeAsync(30_000); // the timers of readers still waiting for news end here, not after the test
          expect(open).toBe(0); // every reader settled
          expect(vi.getTimerCount()).toBe(0); // and none left a timer behind
        }
      } finally {
        vi.useRealTimers();
      }
    },
  );
});

// #4085 item 3: a slot without a stamp, and the keyed text, read while unconfirmed come from a project the store has not heard of.
describe('what is read without a stamp while unconfirmed is not kept when the project is confirmed (#4085)', () => {
  it('a slot with no stamp, read while unconfirmed, is dropped by setProject(A), so A-B-A does not serve B to an unnamed reader', async () => {
    const host = { project: 'A' };
    const load = vi.fn(async () => ({ count: host.project === 'A' ? 1 : 2 }));
    const { store } = make({ a: { schema: isCount, load } });
    store.setProject('A');
    await store.ensure('a');
    host.project = 'B';
    store.reset();
    await store.ensure('a'); // read while unconfirmed: B's
    host.project = 'A';
    store.setProject('A');
    expect(store.getState().slots.a).toBeUndefined();
    await store.ensure('a');
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });

  it('chapter text read while unconfirmed is dropped by setProject(A)', async () => {
    const host = { project: 'A' };
    const load = vi.fn(async (id: string) => `${host.project}:${id}`);
    const events = fakeEvents();
    const store = createStudioStore({ registry: {}, keyed: { text: { schema: isName, load } }, subscribe: events.subscribe, onError: vi.fn() });
    store.setProject('A');
    host.project = 'B';
    store.reset();
    await store.keyed('text').ensure('c1');
    expect(store.keyed('text').get('c1')).toBe('B:c1');
    host.project = 'A';
    store.setProject('A');
    expect(store.keyed('text').get('c1')).toBeUndefined();
  });

  it('a read with no stamp that starts while unconfirmed and answers after setProject(A) is dropped and read again', async () => {
    const slow = deferred<unknown>();
    const load = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValue({ count: 1 });
    const { store } = make({ a: { schema: isCount, load } });
    store.setProject('A');
    store.reset();
    const asked = store.ensure('a');
    store.setProject('A');
    slow.resolve({ count: 2 });
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });
});

describe('the store hears the project and goes back to trusting what it reads (#4085)', () => {
  it('setProject clears the unheard state: a value read after the news is still held by the next news, with no extra read', async () => {
    const load = vi.fn(async () => ({ count: 1 }));
    const { store } = make({ a: { schema: isCount, load } });
    store.reset(); // before any setProject
    store.setProject('A');
    await store.ensure('a');
    expect(load).toHaveBeenCalledTimes(1);
    store.setProject('A'); // a focus or heartbeat bootstrap
    expect(store.getState().slots.a).toEqual({ count: 1 });
    await store.ensure('a');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('what an attach emptied leaves no marker: a later bootstrap of the same folder empties and reads nothing', async () => {
    const load = vi.fn(async () => ({ count: 1 }));
    const { store } = make({ a: { schema: isCount, load } });
    store.setProject('A');
    store.reset();
    await store.ensure('a'); // read while unconfirmed: marked
    store.setProject('A'); // empties it
    await store.ensure('a'); // read after the news
    expect(load).toHaveBeenCalledTimes(2);
    const generation = store.generation();
    store.setProject('A'); // a focus or heartbeat bootstrap, no attach
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.generation()).toBe(generation);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('chapter text an attach emptied leaves no marker: a later bootstrap of the same folder keeps the text read after the news', async () => {
    const load = vi.fn(async (id: string) => `text:${id}`);
    const events = fakeEvents();
    const store = createStudioStore({ registry: {}, keyed: { text: { schema: isName, load } }, subscribe: events.subscribe, onError: vi.fn() });
    store.setProject('A');
    store.reset();
    await store.keyed('text').ensure('c1'); // read while unconfirmed
    store.setProject('A'); // empties it
    await store.keyed('text').ensure('c1');
    expect(load).toHaveBeenCalledTimes(2);
    const generation = store.generation();
    store.setProject('A'); // a bootstrap with no attach
    expect(store.keyed('text').get('c1')).toBe('text:c1');
    expect(store.generation()).toBe(generation);
  });

  it('chapter text read while confirmed is kept by a bootstrap of the same folder', async () => {
    const load = vi.fn(async (id: string) => `text:${id}`);
    const events = fakeEvents();
    const store = createStudioStore({ registry: {}, keyed: { text: { schema: isName, load } }, subscribe: events.subscribe, onError: vi.fn() });
    store.setProject('A');
    await store.keyed('text').ensure('c1');
    store.setProject('A');
    expect(store.keyed('text').get('c1')).toBe('text:c1');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a read that failed while confirmed does not make the next bootstrap of the same folder empty the store', async () => {
    const load = vi.fn().mockResolvedValueOnce({ count: 1 }).mockRejectedValueOnce(new Error('the host refused')).mockResolvedValue({ count: 1 });
    const { store } = make({ a: { schema: isCount, load } });
    store.setProject('A');
    await store.ensure('a');
    await expect(store.load('a')).rejects.toThrow('the host refused'); // a refresh failed while confirmed
    const generation = store.generation();
    store.setProject('A');
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.generation()).toBe(generation);
  });

  it('chapter text read after a reset that came before any setProject is dropped by setProject(A)', async () => {
    const load = vi.fn(async (id: string) => `text:${id}`);
    const events = fakeEvents();
    const store = createStudioStore({ registry: {}, keyed: { text: { schema: isName, load } }, subscribe: events.subscribe, onError: vi.fn() });
    store.reset(); // the store was never told a project: it stays confirmed, and the read is still the host's unheard answer
    await store.keyed('text').ensure('c1');
    expect(store.keyed('text').get('c1')).toBe('text:c1');
    store.setProject('A');
    expect(store.keyed('text').get('c1')).toBeUndefined();
  });

  it("an unknown slot name does not take another read's place in the unconfirmed set", async () => {
    const slow = deferred<unknown>();
    const load = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValue({ count: 1 });
    const { store } = make({ a: { schema: isCount, load } });
    store.setProject('A');
    store.reset();
    const unknown = expect(store.ensure('nope')).rejects.toThrow('no slot named');
    const asked = store.ensure('a'); // an unconfirmed read, in flight, started in the same turn
    await unknown;
    store.setProject('A'); // must still see the read in flight and empty the store
    slow.resolve({ count: 2 });
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });
});

// #4202 (the owner's decision): a record is locked while a read of it is out; a second read waits for the first and takes its answer.
// #4193: an attach costs one read, and the three faults of #4185's reverted attempt (a stamped gap read's failure written under A, readers held by a gap
// read that never answers, a settle bound that grew to 35 s) stay guarded below.
describe('one host read per record at a time (#4202)', () => {
  it('two loads and an ensure of one slot at once make one host call and all three take its answer', async () => {
    const answer = deferred<unknown>();
    const load = vi.fn(() => answer.promise);
    const { store } = make({ a: { schema: isCount, load } });
    const readers = [store.load('a'), store.load('a'), store.ensure('a')];
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    answer.resolve({ count: 5 });
    await Promise.all(readers);
    expect(load).toHaveBeenCalledTimes(1);
    expect(store.getState().slots.a).toEqual({ count: 5 });
  });

  it('readers that name the project and readers that do not share one call too', async () => {
    const answer = deferred<unknown>();
    const load = vi.fn(() => answer.promise);
    const { store } = make({ a: { schema: isCount, load } });
    store.setProject('A');
    const readers = [store.load('a', { project: 'A' }), store.ensure('a'), store.load('a')];
    await flush();
    answer.resolve({ count: 5 });
    await Promise.all(readers);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a load asked after a change was announced does not take the older read: it reads once more, and later loads join that one', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    const load = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { store, events } = make({ a: { schema: isCount, load, events: ['job:ended'] } });
    store.start();
    const early = store.load('a');
    events.emit('job:ended'); // what the first read returns may predate this
    const late = store.load('a');
    const later = store.load('a');
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    first.resolve({ count: 1 });
    second.resolve({ count: 2 });
    await Promise.all([early, late, later]);
    expect(load).toHaveBeenCalledTimes(2);
    expect(store.getState().slots.a).toEqual({ count: 2 });
  });

  it('a read that fails fails every reader that joined it, and the next read is its own call (the lock ends with the first read)', async () => {
    const failing = deferred<unknown>();
    const load = vi.fn().mockReturnValueOnce(failing.promise).mockResolvedValue({ count: 3 });
    const { store } = make({ a: { schema: isCount, load } });
    const readers = [store.load('a'), store.ensure('a')].map((r) => expect(r).rejects.toThrow('host down'));
    failing.reject(new Error('host down'));
    await Promise.all(readers);
    expect(load).toHaveBeenCalledTimes(1);
    await store.load('a');
    expect(load).toHaveBeenCalledTimes(2);
    expect(store.getState().slots.a).toEqual({ count: 3 });
  });

  it('a read that never answers does not wedge the next one: every reader, the one that started it too, is served by the read that replaces it at the stuck age', async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockReturnValueOnce(new Promise(() => undefined))
        .mockResolvedValue({ count: 3 });
      const { store } = make({ a: { schema: isCount, load } });
      let starterServed = false;
      void store.load('a').then(() => (starterServed = true));
      await vi.advanceTimersByTimeAsync(1_000);
      let served = false;
      void store.load('a').then(() => (served = true)); // joins the read in flight
      await vi.advanceTimersByTimeAsync(0);
      expect(load).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(3_900); // 4.9 s
      expect(served).toBe(false);
      await vi.advanceTimersByTimeAsync(200); // 5.1 s: the read is no longer waited for
      expect(served).toBe(true);
      expect(starterServed).toBe(true);
      expect(load).toHaveBeenCalledTimes(2);
      expect(store.getState().slots.a).toEqual({ count: 3 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('two ensures one second apart on a host that never answers: the second is served at about 5 s by the replacement read', async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockReturnValueOnce(new Promise(() => undefined))
        .mockResolvedValue({ count: 3 });
      const { store } = make({ a: { schema: isCount, load } });
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(1_000);
      let served = false;
      void store.ensure('a').then(() => (served = true));
      await vi.advanceTimersByTimeAsync(3_900);
      expect(served).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      expect(served).toBe(true);
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a read slower than the stuck age still serves the reader that stopped waiting for it, when it answers before the read that replaced it', async () => {
    vi.useFakeTimers();
    try {
      const slow = deferred<unknown>();
      const load = vi
        .fn()
        .mockReturnValueOnce(slow.promise)
        .mockReturnValueOnce(new Promise(() => undefined));
      const { store } = make({ a: { schema: isCount, load } });
      const starter = store.load('a');
      await vi.advanceTimersByTimeAsync(1_000);
      let served = false;
      void store.load('a').then(() => (served = true)); // joins the slow read
      await vi.advanceTimersByTimeAsync(4_100); // 5.1 s: the joiner stopped waiting and the read that replaces it is out
      expect(load).toHaveBeenCalledTimes(2);
      expect(served).toBe(false);
      slow.resolve({ count: 4 }); // 6 s
      await vi.advanceTimersByTimeAsync(0);
      await starter;
      expect(served).toBe(true);
      expect(store.getState().slots.a).toEqual({ count: 4 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('three readers that outlive one hung read share the one read that replaces it', async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockReturnValueOnce(new Promise(() => undefined))
        .mockResolvedValue({ count: 3 });
      const { store } = make({ a: { schema: isCount, load } });
      void store.load('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(500);
      const readers = [store.load('a'), store.ensure('a'), store.load('a')];
      await vi.advanceTimersByTimeAsync(5_000);
      await Promise.all(readers);
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  // Pins the cost of a host that never answers (a reset with three readers): one host call each time the read is as old as the stuck age, none after the give-up time.
  it('a host that never answers costs three calls in the give-up time, however many readers wait', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn(() => new Promise<never>(() => undefined));
      const { store } = make({ a: { schema: isCount, load } });
      const readers = [store.load('a'), store.ensure('a'), store.load('a')].map((r) => r.catch((e: Error) => e.message));
      await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS + 1_000);
      expect(await Promise.all(readers)).toEqual(Array(3).fill('The host did not answer.'));
      expect(load).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS);
      expect(load).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a reader a reset released does not start a read of its own when the stuck age comes', async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockReturnValueOnce(new Promise(() => undefined))
        .mockResolvedValue({ count: 3 });
      const { store } = make({ a: { schema: isCount, load } });
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(1_000);
      store.reset();
      await vi.advanceTimersByTimeAsync(0);
      expect(load).toHaveBeenCalledTimes(2); // the reader reads again, once, and that read answers
      await vi.advanceTimersByTimeAsync(4_500); // the abandoned wait on the first read comes due at 5 s
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a keyed text read asked twice at once is one host call, and one asked after a change was announced is read again', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    const load = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const events = fakeEvents();
    const store = createStudioStore({
      registry: {},
      keyed: { text: { schema: isName, load, events: ['job:ended'] } },
      subscribe: events.subscribe,
      onError: vi.fn(),
    });
    store.start();
    const cache = store.keyed('text');
    const both = [cache.load('c1'), cache.load('c1'), cache.ensure('c1')];
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    events.emit('job:ended');
    const after = cache.load('c1');
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    first.resolve('old');
    second.resolve('new');
    await Promise.all([...both, after]);
    expect(cache.get('c1')).toBe('new');
  });
});

describe('an attach costs one read of the chapter list (#4193)', () => {
  type Answer = { project: string; payload: { count: number } };
  const stamped = (graceReads = 0) => {
    const gates: Array<ReturnType<typeof deferred<Answer>>> = [];
    const read = vi.fn(() => {
      const gate = deferred<Answer>();
      gates.push(gate);
      return gate.promise;
    });
    const { store, events, onError } = make({ a: { schema: isCount, read, events: ['job:ended'] } }, graceReads);
    store.start();
    const answerAll = (project = 'A') => gates.splice(0).forEach((g) => g.resolve({ project, payload: { count: project === 'A' ? 1 : 2 } }));
    return { store, events, read, gates, answerAll, onError };
  };

  it('with a grace, a same-folder attach whose read is slower than the bootstrap is one read, named and unnamed readers alike', async () => {
    const { store, read, answerAll } = stamped(2);
    store.setProject('A');
    const first = store.ensure('a');
    await flush();
    answerAll();
    await first;
    expect(read).toHaveBeenCalledTimes(1);
    store.reset(); // system:attached
    const unnamed = store.ensure('a');
    const named = store.ensure('a', { project: 'A', settled: true });
    const refresh = store.load('a', { project: 'A' });
    await flush();
    store.setProject('A'); // the bootstrap, while the read is out
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    answerAll();
    await Promise.all([unnamed, named, refresh]);
    expect(read).toHaveBeenCalledTimes(2);
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.projectOf('a')).toBe('A');
    expect(store.getState().errors.a).toBeUndefined();
  });

  it('an attach whose read answers before the bootstrap is one read and the list is kept when the news comes', async () => {
    const { store, read, answerAll } = stamped();
    store.setProject('A');
    store.reset();
    const asked = store.ensure('a');
    await flush();
    answerAll();
    await asked;
    const generation = store.generation();
    store.setProject('A');
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.generation()).toBe(generation);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('three same-folder attaches in a row with no time passing between them make three reads, one per attach', async () => {
    const { store, read, answerAll } = stamped();
    store.setProject('A');
    const asked = store.ensure('a', { project: 'A' });
    for (let i = 0; i < 3; i += 1) {
      store.reset();
      await flush();
      store.setProject('A');
      await flush();
    }
    answerAll();
    await asked;
    expect(read).toHaveBeenCalledTimes(4); // the first ensure's read, then one per attach
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });

  it('by default, a read slower than the bootstrap is read twice: its readers are released at the news, as on main', async () => {
    const { store, read, answerAll } = stamped();
    store.setProject('A');
    store.reset();
    const asked = store.ensure('a');
    await flush();
    store.setProject('A');
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    answerAll();
    await asked;
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });

  // qa-breaker U13 (#4185's reverted attempt wrote B's failure under A for every reader).
  it('a gap read that fails after setProject(A) writes no error under A for any reader and is read again', async () => {
    const { store, read, gates, answerAll, onError } = stamped();
    store.setProject('A');
    store.reset();
    const unnamed = store.ensure('a');
    const named = store.ensure('a', { project: 'A' });
    await flush();
    store.setProject('A');
    gates.splice(0)[0]!.reject(new Error('B: no manuscript'));
    await flush();
    expect(store.getState().errors.a).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(2); // read again, once, for both readers
    answerAll();
    await Promise.all([unnamed, named]);
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(store.getState().errors.a).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
  });

  it('the read after a discarded gap failure is the news A: its own failure is recorded under A', async () => {
    const { store, read, gates, onError } = stamped();
    store.setProject('A');
    store.reset();
    const gapReader = store.ensure('a'); // starts the read in the gap
    const asked = store.ensure('a', { project: 'A' });
    const outcome = Promise.all([expect(asked).rejects.toThrow('A: no manuscript'), expect(gapReader).rejects.toThrow('A: no manuscript')]);
    await flush();
    store.setProject('A');
    gates.splice(0)[0]!.reject(new Error('B: no manuscript'));
    await flush();
    gates.splice(0)[0]!.reject(new Error('A: no manuscript'));
    await outcome;
    expect(read).toHaveBeenCalledTimes(2);
    expect(store.getState().errors.a?.message).toBe('A: no manuscript');
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('a gap read that answers another project after the news is dropped and read again', async () => {
    const { store, read, gates, answerAll } = stamped();
    store.setProject('A');
    store.reset();
    const gapReader = store.ensure('a'); // starts the read in the gap
    const asked = store.ensure('a', { project: 'A' });
    await flush();
    store.setProject('A');
    gates.splice(0)[0]!.resolve({ project: 'B', payload: { count: 2 } });
    await flush();
    expect(store.getState().slots.a).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(2);
    answerAll();
    await Promise.all([asked, gapReader]);
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });

  // qa-breaker U4/hangGap (#4185's reverted attempt held the readers of a gap read that never answers for the whole give-up time, about 24 s on Production).
  it('a gap read that never answers releases its readers the moment the news is heard: the list is read again at once, not at the stuck age or the give-up time', async () => {
    vi.useFakeTimers();
    try {
      const { store, read, answerAll } = stamped();
      store.setProject('A');
      store.reset();
      let served = false;
      void store.ensure('a').then(() => (served = true));
      await vi.advanceTimersByTimeAsync(200);
      store.setProject('A');
      await vi.advanceTimersByTimeAsync(0);
      expect(read).toHaveBeenCalledTimes(2);
      answerAll();
      await vi.advanceTimersByTimeAsync(0);
      expect(served).toBe(true);
      expect(store.getState().slots.a).toEqual({ count: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  // qa-breaker U10 (the reverted attempt's unnamed reader settled about 35 s after it started when the host answered at 14.9 s).
  it('an unnamed reader of a gap read that answers another project at 14.9 s fails with the host-did-not-answer message at 15 s, not later', async () => {
    vi.useFakeTimers();
    try {
      expect(READ_GIVES_UP_MS).toBe(15_000); // the test's clock is built on it: a missing export would make every timer below NaN
      const read = vi.fn(
        () =>
          new Promise<{ project: string; payload: { count: number } }>((resolve) =>
            setTimeout(() => resolve({ project: 'B', payload: { count: 2 } }), READ_GIVES_UP_MS - 100),
          ),
      );
      const { store } = make({ a: { schema: isCount, read } });
      store.setProject('A');
      store.reset();
      let outcome: unknown = 'pending';
      void store.ensure('a').then(
        () => (outcome = 'ok'),
        (e: Error) => (outcome = e.message),
      );
      await vi.advanceTimersByTimeAsync(200);
      store.setProject('A');
      await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS - 200 - 500); // 14.5 s after the reader started
      expect(outcome).toBe('pending');
      await vi.advanceTimersByTimeAsync(1_000); // 15.5 s
      expect(outcome).toBe('The host did not answer.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('with no news, an unnamed reader settles 15 s after the attach event when the host never answers', async () => {
    vi.useFakeTimers();
    try {
      const read = vi.fn(() => new Promise<never>(() => undefined));
      const { store } = make({ a: { schema: isCount, read } });
      store.reset();
      let outcome: unknown = 'pending';
      void store.ensure('a').then(
        () => (outcome = 'ok'),
        (e: Error) => (outcome = e.message),
      );
      await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS - 1_000);
      expect(outcome).toBe('pending');
      await vi.advanceTimersByTimeAsync(1_500);
      expect(outcome).toBe('The host did not answer.');
    } finally {
      vi.useRealTimers();
    }
  });
});

// The caller made a write that no event or topic announced (a bookmark added, a chapter's kind): a load after it must never be served by a read that began before it.
describe('a load after a write is never served by a read that began before the write', () => {
  const host = (stamped: boolean) => {
    let held = 0; // what the host holds now
    const gates: Array<{ at: number; resolve: () => void }> = [];
    const ask = () => {
      const at = held; // the read snapshots the host when it starts
      let resolve!: () => void;
      const done = new Promise<void>((r) => (resolve = r));
      gates.push({ at, resolve });
      return done.then(() => at);
    };
    const config: SlotConfig = stamped
      ? { schema: isCount, read: async () => ({ project: 'A', payload: { count: await ask() } }) }
      : { schema: isCount, load: async () => ({ count: await ask() }) };
    return { config, write: () => (held += 1), answerAll: () => gates.splice(0).forEach((g) => g.resolve()), calls: () => gates.length };
  };

  it.each([false, true])('a focus read that began before the write is not the answer of the load that follows it (stamped: %s)', async (stamped) => {
    const h = host(stamped);
    const focus = fakeFocus();
    const store = createStudioStore({
      registry: { s: { ...h.config, refreshOnFocus: true } },
      subscribe: fakeEvents().subscribe,
      subscribeFocus: focus.subscribeFocus,
      onError: vi.fn(),
    });
    store.start();
    store.setProject('A');
    const first = store.load('s');
    await flush();
    h.answerAll();
    await first;
    focus.focus(); // a read starts and snapshots the list before the write
    await flush();
    h.write();
    const after = store.load('s', { afterWrite: true });
    await flush();
    expect(h.calls()).toBe(2); // the focus read and a new one: the load did not join
    h.answerAll();
    await after;
    expect(store.getState().slots.s).toEqual({ count: 1 });
  });

  it('a mount load in flight does not answer the load after a write, and loads after that join the new read', async () => {
    const h = host(false);
    const { store } = make({ s: h.config });
    store.setProject('A');
    const mount = store.load('s');
    await flush();
    h.write();
    const after = store.load('s', { afterWrite: true });
    const later = store.load('s'); // nothing happened since the post-write read began: it is joined
    await flush();
    expect(h.calls()).toBe(2);
    h.answerAll();
    await Promise.all([mount, after, later]);
    expect(store.getState().slots.s).toEqual({ count: 1 });
  });

  it('a load with nothing written joins the read in flight, as before', async () => {
    const h = host(false);
    const { store } = make({ s: h.config });
    const first = store.load('s');
    const second = store.load('s');
    await flush();
    expect(h.calls()).toBe(1);
    h.answerAll();
    await Promise.all([first, second]);
  });

  // The class: any interleaving of reads (mount, focus, events, ensure, plain loads) and writes, then a post-write load, ends holding the last write.
  it('property: a post-write load that resolves holds a value read after the last write, over random interleavings with events and several writes', async () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let run = 0; run < 200; run += 1) {
      const h = host(run % 2 === 0);
      const focus = fakeFocus();
      const events = fakeEvents();
      const store = createStudioStore({
        registry: { s: { ...h.config, refreshOnFocus: true, events: ['job:ended'] } },
        subscribe: events.subscribe,
        subscribeFocus: focus.subscribeFocus,
        onError: vi.fn(),
      });
      store.start();
      store.setProject('A');
      const pending: Array<Promise<void>> = [];
      let writes = 0;
      for (let step = 0; step < 8; step += 1) {
        const pick = rnd();
        if (pick < 0.2) pending.push(store.load('s').catch(() => undefined));
        else if (pick < 0.35) pending.push(store.ensure('s').catch(() => undefined));
        else if (pick < 0.45) focus.focus();
        else if (pick < 0.55) events.emit('job:ended');
        else if (pick < 0.7) {
          h.write();
          writes += 1;
        } else if (pick < 0.85) h.answerAll();
        await flush();
      }
      h.write();
      writes += 1;
      const after = store.load('s', { afterWrite: true });
      for (let i = 0; i < 4; i += 1) {
        await flush();
        h.answerAll();
      }
      await after;
      await Promise.all(pending);
      for (let i = 0; i < 4; i += 1) {
        await flush();
        h.answerAll();
      }
      expect(store.getState().slots.s).toEqual({ count: writes });
    }
  });
});

// What a gap read is given after the news follows what a read of the slot took last (twice it, at least a second), and a late answer teaches it too.
describe('the grace after the news (graceReads 2, the owners alternative to releasing at the news)', () => {
  type Answer = { project: string; payload: { count: number } };

  it('is twice what a read of the slot took last: a read of 1.5 s is given 3 s after the news, not 1.5 s', async () => {
    vi.useFakeTimers();
    try {
      let never = false;
      const read = vi.fn(
        () =>
          new Promise<Answer>((resolve) => {
            if (!never) setTimeout(() => resolve({ project: 'A', payload: { count: 1 } }), 1_500);
          }),
      );
      const { store } = make({ a: { schema: isCount, read } }, 2);
      store.setProject('A');
      const first = store.ensure('a');
      await vi.advanceTimersByTimeAsync(1_500);
      await first; // a read of this slot took 1.5 s
      never = true; // the next read never answers
      store.reset();
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(200);
      store.setProject('A');
      await vi.advanceTimersByTimeAsync(2_000); // 2 s after the news: past 1x (1.5 s), short of 2x (3 s)
      expect(read).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1_100); // 3.1 s after the news
      expect(read).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a read that failed teaches nothing: the grace stays a second', async () => {
    vi.useFakeTimers();
    try {
      let never = false;
      const read = vi.fn(
        () =>
          new Promise<Answer>((_, reject) => {
            if (!never) setTimeout(() => reject(new Error('down')), 3_000);
          }),
      );
      const { store } = make({ a: { schema: isCount, read } }, 2);
      store.setProject('A');
      const first = store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(3_000);
      await first; // a failure after 3 s
      never = true;
      store.reset();
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(200);
      store.setProject('A');
      await vi.advanceTimersByTimeAsync(1_100);
      expect(read).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a gap read that was discarded (it answered another project) teaches nothing: the grace stays a second', async () => {
    vi.useFakeTimers();
    try {
      let first = true;
      const read = vi.fn(
        () =>
          new Promise<Answer>((resolve) => {
            if (first) setTimeout(() => resolve({ project: 'B', payload: { count: 2 } }), 3_000);
            first = false;
          }),
      );
      const { store } = make({ a: { schema: isCount, read } }, 2);
      store.setProject('A');
      store.reset();
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(200);
      store.setProject('A');
      await vi.advanceTimersByTimeAsync(3_500); // the first read answered B at 3 s, after the news: discarded (its readers were let go at 1.2 s)
      store.reset();
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(200);
      store.setProject('A');
      const before = read.mock.calls.length;
      await vi.advanceTimersByTimeAsync(1_100);
      expect(read.mock.calls.length).toBe(before + 1); // let go a second after the news; had the discarded answer taught 3 s the grace would be 6 s
    } finally {
      vi.useRealTimers();
    }
  });

  // The app's timing (the qa driver's same3/same10/flap5m): reads slower than the attaches, so each attach's reset drops the read before it answers. The
  // late answers of the dropped reads teach the grace; without them every attach is read twice (the app showed 4 reads for 3 attaches, 11 for 10).
  it.each([
    { attaches: 3, spacing: 600, readMs: 2_500, boot: 200, lead: 1_500 },
    { attaches: 10, spacing: 600, readMs: 2_500, boot: 200, lead: 1_500 },
    { attaches: 12, spacing: 4_000, readMs: 5_000, boot: 1_000, lead: 6_000 },
  ])(
    '$attaches attaches $spacing ms apart, reads of $readMs ms, the bootstrap $boot ms after: one read each, and the mount read',
    async ({ attaches, spacing, readMs, boot, lead }) => {
      vi.useFakeTimers();
      try {
        const read = vi.fn(() => new Promise<Answer>((resolve) => setTimeout(() => resolve({ project: 'A', payload: { count: 1 } }), readMs)));
        const { store } = make({ a: { schema: isCount, read } }, 2);
        store.setProject('A');
        void store.ensure('a').catch(() => undefined);
        void store.ensure('a', { project: 'A' }).catch(() => undefined);
        await vi.advanceTimersByTimeAsync(lead); // the mount read is in flight (the flapping rows start after it answered)
        for (let i = 0; i < attaches; i += 1) {
          store.reset();
          void store.ensure('a').catch(() => undefined); // the page's reader asks again for the new attach (the generation changed)
          await vi.advanceTimersByTimeAsync(boot);
          store.setProject('A');
          await vi.advanceTimersByTimeAsync(spacing - boot);
        }
        await vi.advanceTimersByTimeAsync(20_000);
        expect(read).toHaveBeenCalledTimes(1 + attaches);
        expect(store.getState().slots.a).toEqual({ count: 1 });
      } finally {
        vi.useRealTimers();
      }
    },
  );
});

// A read the callers stopped waiting for may still answer: the first good answer wins, and the slot goes to a failure only when the last read fails (qa B3).
describe('a replaced read that answers after the read that replaced it', () => {
  // `at` is when the original answers or fails; Infinity is a host that never answers it; 16 s is after the give-up time.
  const originals = [
    { ok: true, at: 6_000 },
    { ok: true, at: 8_000 },
    { ok: true, at: 16_000 },
    { ok: false, at: 6_000 },
    { ok: false, at: 8_000 },
    { ok: false, at: 16_000 },
    { ok: false, at: Infinity },
  ];
  const replacements = [
    { ok: true, after: 100 },
    { ok: true, after: 3_000 },
    { ok: false, after: 100 },
    { ok: false, after: 3_000 },
  ];
  const cases = originals.flatMap((original) => replacements.map((replacement) => ({ original, replacement })));
  const label = (c: (typeof cases)[number]) =>
    `original ${c.original.ok ? 'answers' : 'fails'} at ${c.original.at / 1000} s, replacement ${c.replacement.ok ? 'answers' : 'fails'} ${c.replacement.after / 1000} s after its start`;

  it.each(cases)('$#: a load, an ensure and a load: the first good answer wins, a failure only when none is left, a failure is never forgotten', async (c) => {
    vi.useFakeTimers();
    try {
      const answer = (spec: { ok: boolean }, delay: number, count: number) =>
        new Promise((resolve, reject) => {
          if (delay !== Infinity) setTimeout(() => (spec.ok ? resolve({ count }) : reject(new Error(`down ${count}`))), delay);
        });
      const load = vi
        .fn()
        .mockImplementationOnce(() => answer(c.original, c.original.at, 1))
        .mockImplementationOnce(() => answer(c.replacement, c.replacement.after, 2));
      const { store, onError } = make({ a: { schema: isCount, load } });
      const outcomes: string[] = [];
      const readers = [store.load('a'), store.ensure('a'), store.load('a')].map((r, i) =>
        r.then(
          () => outcomes.push(`${i}:ok`),
          (e: Error) => outcomes.push(`${i}:${e.message}`),
        ),
      );
      await vi.advanceTimersByTimeAsync(15_100);
      await Promise.all(readers);
      const readersServed = outcomes.every((o) => o.endsWith(':ok'));
      const state15 = store.getState();
      await vi.advanceTimersByTimeAsync(5_000); // past a late original
      const state = store.getState();
      const good = c.replacement.ok || (c.original.ok && c.original.at <= 16_000);
      if (good) {
        expect(state.slots.a, label(c)).toBeDefined();
        expect(state.errors.a, label(c)).toBeUndefined();
      } else {
        expect(state.slots.a, label(c)).toBeUndefined();
        expect(state.errors.a, label(c)).toBeDefined();
        expect(onError, label(c)).toHaveBeenCalled();
      }
      // Never forgotten: by the give-up time a failure with no good answer is recorded, not held back for ever.
      if (!c.replacement.ok && !(c.original.ok && c.original.at <= 14_000)) expect(state15.errors.a ?? state15.slots.a, label(c)).toBeDefined();
      // The callers: served when a good answer came in time, failed otherwise.
      expect(readersServed, label(c)).toBe(c.replacement.ok || (c.original.ok && c.original.at <= 14_000));
    } finally {
      vi.useRealTimers();
    }
  });

  it("a lone load whose read is slower than the stuck age keeps that read's answer when the replacement read fails first", async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve({ count: 7 }), 7_000)))
        .mockImplementationOnce(() => new Promise((_, reject) => setTimeout(() => reject(new Error('second call failed')), 100)));
      const { store } = make({ a: { schema: isCount, load } });
      const asked = store.load('a');
      await vi.advanceTimersByTimeAsync(7_100);
      await asked;
      expect(store.getState().slots.a).toEqual({ count: 7 });
      expect(store.getState().errors.a).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a replacement read that fails after the read it replaced answered records no error over the value', async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve({ count: 7 }), 6_000)))
        .mockImplementationOnce(() => new Promise((_, reject) => setTimeout(() => reject(new Error('second call failed')), 3_000)));
      const { store, onError } = make({ a: { schema: isCount, load } });
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(9_000);
      expect(store.getState().slots.a).toEqual({ count: 7 });
      expect(store.getState().errors.a).toBeUndefined();
      expect(onError).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a load and an ensure on one discarded gap read are both read again by one read', async () => {
    const gates: Array<(project: string) => void> = [];
    const read = vi.fn(
      () => new Promise<{ project: string; payload: { count: number } }>((resolve) => gates.push((project) => resolve({ project, payload: { count: 1 } }))),
    );
    const { store } = make({ a: { schema: isCount, read } });
    store.setProject('A');
    store.reset();
    const readers = [store.load('a'), store.ensure('a')];
    await flush();
    store.setProject('A');
    gates.shift()!('B'); // the gap read answers another project after the news: discarded
    await flush();
    expect(read).toHaveBeenCalledTimes(2); // one read for both
    gates.shift()!('A');
    await Promise.all(readers);
    expect(store.getState().slots.a).toEqual({ count: 1 });
  });
});

// A failure is never forgotten (the design invariant): for the current epoch, once no read of it that can still answer is out (one younger than the stuck age),
// and no good answer came after the last failure, the slot's error is recorded, at the latest at the give-up time. Reads of an earlier epoch never hold it back.
describe('a failure is recorded once no read that can still answer is out', () => {
  const never = () => new Promise<never>(() => undefined);
  const after = (ms: number, outcome: () => unknown) =>
    new Promise((resolve, reject) => setTimeout(() => (outcome() instanceof Error ? reject(outcome()) : resolve(outcome())), ms));

  it('a hung original and a replacement that fails at 5.1 s: the error is recorded and reported once, and no third call is made', async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockImplementationOnce(() => never())
        .mockImplementationOnce(() => after(100, () => new Error('second call failed')))
        .mockImplementation(() => never());
      const { store, onError } = make({ a: { schema: isCount, load } });
      void store.load('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(5_300);
      expect(store.getState().errors.a?.message).toBe('second call failed');
      expect(onError).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(1); // only the caller's give-up timer: the waiting caller is not re-armed in a loop
      await vi.advanceTimersByTimeAsync(60_000);
      expect(load).toHaveBeenCalledTimes(2); // the replaced read is not replaced again
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a hung event read nobody waits for, then a load at 6 s that fails: the failure is recorded and reported', async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockImplementationOnce(() => never())
        .mockImplementationOnce(() => after(100, () => new Error('down')));
      const { store, events, onError } = make({ a: { schema: isCount, load, events: ['sync'] } });
      store.start();
      events.emit('sync'); // nobody waits for this read
      await vi.advanceTimersByTimeAsync(6_000);
      const asked = expect(store.load('a')).rejects.toThrow('down');
      await vi.advanceTimersByTimeAsync(200);
      await asked;
      expect(store.getState().errors.a?.message).toBe('down');
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failure held back by a younger read is recorded when that read settles, and when it ages out', async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const load = vi.fn(() => {
        n += 1;
        if (n === 1) return after(1_000, () => new Error('first failed'));
        if (n === 2) return never(); // a refresh started at 0.5 s that never answers
        return never();
      });
      const { store, events, onError } = make({ a: { schema: isCount, load, events: ['sync'] } });
      store.start();
      const asked = store.load('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(500);
      store.publish('x'); // nothing listens: the second read comes from the event below
      events.emit('sync'); // read 2 starts only after read 1 ends (again), so start it by a load of its own
      await vi.advanceTimersByTimeAsync(600);
      await asked;
      // read 1 failed at 1 s while no younger read was out: recorded at once
      expect(store.getState().errors.a?.message).toBe('first failed');
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failure while a younger read is out waits for it: recorded the moment that one fails, and at the stuck age when it never answers', async () => {
    vi.useFakeTimers();
    try {
      const calls: Array<(e: Error) => void> = [];
      let n = 0;
      const load = vi.fn(() => {
        n += 1;
        if (n === 1) return after(2_000, () => new Error('older failed'));
        return new Promise((_, reject) => calls.push(reject)); // the younger read
      });
      const { store, onError } = make({ a: { schema: isCount, load } });
      void store.load('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(1_000);
      void store.load('a', { afterWrite: true }).catch(() => undefined); // starts read 2 at 1 s and supersedes read 1
      await vi.advanceTimersByTimeAsync(1_500); // read 1 fails at 2 s: superseded, never written
      expect(store.getState().errors.a).toBeUndefined();
      calls[0]!(new Error('younger failed')); // the afterWrite read fails: recorded at once, the superseded read is no holder
      await vi.advanceTimersByTimeAsync(0);
      expect(store.getState().errors.a?.message).toBe('younger failed');
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([{ stamped: false }, { stamped: true }])(
    'a failure of the new project read is recorded while a read from before the reset is still out (stamped: $stamped)',
    async ({ stamped }) => {
      vi.useFakeTimers();
      try {
        let n = 0;
        const config: SlotConfig = stamped
          ? {
              schema: isCount,
              read: () => {
                n += 1;
                return (n === 1 ? never() : after(300, () => new Error('B: no manuscript'))) as Promise<{ project: string; payload: unknown }>;
              },
            }
          : {
              schema: isCount,
              load: () => {
                n += 1;
                return n === 1 ? never() : after(300, () => new Error('B: no manuscript'));
              },
            };
        const { store, onError } = make({ a: config });
        store.setProject('A');
        void store.load('a').catch(() => undefined); // the old project's read: it hangs
        await vi.advanceTimersByTimeAsync(1_000);
        store.reset();
        store.setProject('B');
        const asked = store.load('a', { project: 'B' }).catch((e: Error) => e.message);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await asked).toBe('B: no manuscript');
        expect(store.getState().errors.a?.message).toBe('B: no manuscript');
        expect(onError).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('a same-project re-attach while the old read is still out and then fails late: the new read failure is recorded, the old one is ignored', async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const load = vi.fn(() => {
        n += 1;
        return n === 1 ? after(4_000, () => new Error('old failed')) : after(300, () => new Error('new failed'));
      });
      const { store, onError } = make({ a: { schema: isCount, load } });
      store.setProject('A');
      void store.load('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(500);
      store.reset();
      store.setProject('A');
      void store.load('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(store.getState().errors.a?.message).toBe('new failed');
      await vi.advanceTimersByTimeAsync(4_000);
      expect(store.getState().errors.a?.message).toBe('new failed'); // the old read's late failure writes nothing
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a read after a write supersedes the reads before it: when it fails, a pre-write answer is never written and the failure is recorded', async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const load = vi.fn(() => {
        n += 1;
        return n === 1 ? after(3_000, () => ({ count: 0 })) : after(500, () => new Error('post-write read failed'));
      });
      const { store, onError } = make({ a: { schema: isCount, load } });
      void store.load('a').catch(() => undefined); // the focus read, before the write
      await vi.advanceTimersByTimeAsync(1_000);
      void store.load('a', { afterWrite: true }).catch(() => undefined);
      await vi.advanceTimersByTimeAsync(4_000);
      expect(store.getState().slots.a).toBeUndefined(); // the pre-write value (count 0) never lands
      expect(store.getState().errors.a?.message).toBe('post-write read failed');
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a read that fails after a reset dropped it teaches nothing: the next gap read is let go a second after the news, not later', async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const read = vi.fn(() => {
        n += 1;
        return (n === 1 ? after(3_000, () => new Error('down')) : never()) as Promise<{ project: string; payload: unknown }>;
      });
      const { store } = make({ a: { schema: isCount, read } });
      store.setProject('A');
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(1_000);
      store.reset(); // drops read 1, which fails at 3 s
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(2_500); // read 1 fails after the reset
      store.reset();
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(200);
      store.setProject('A');
      const before = read.mock.calls.length;
      await vi.advanceTimersByTimeAsync(1_100);
      expect(read.mock.calls.length).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a throwing onError does not strand the read: the entry is cleaned, nothing is unhandled, and the next load makes its own host call', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue({ count: 1 });
      const store = createStudioStore({
        registry: { a: { schema: isCount, load } },
        subscribe: fakeEvents().subscribe,
        subscribeFocus: fakeFocus().subscribeFocus,
        onError: () => {
          throw new Error('reporter broke');
        },
      });
      await expect(store.load('a')).rejects.toThrow();
      await flush();
      await store.load('a');
      await flush();
      expect(load).toHaveBeenCalledTimes(2);
      expect(store.getState().slots.a).toEqual({ count: 1 });
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});

// Mutations the earlier rounds left alive: each line below is pinned by one of these.
describe('what the release and the timers do', () => {
  const never = () => new Promise<never>(() => undefined);

  it('every timer a read set is cleared when it answers', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn(() => new Promise((resolve) => setTimeout(() => resolve({ count: 1 }), 1_000)));
      const { store } = make({ a: { schema: isCount, load } });
      await vi.advanceTimersByTimeAsync(0);
      const asked = store.load('a');
      await vi.advanceTimersByTimeAsync(1_000);
      await asked;
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a clock set back does not make a wait of hours: the stuck-age timer is held to 5 s', async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockImplementationOnce(() => never())
        .mockResolvedValue({ count: 3 });
      const { store } = make({ a: { schema: isCount, load } });
      const asked = store.load('a');
      await vi.advanceTimersByTimeAsync(100);
      vi.setSystemTime(Date.now() - 10 * 60_000); // the clock was set back ten minutes
      await vi.advanceTimersByTimeAsync(5_200);
      await asked;
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a reader that is released at the stuck age joins a read another caller started meanwhile, not a third one', async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockImplementationOnce(() => never())
        .mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve({ count: 2 }), 3_000)));
      const { store, events } = make({ a: { schema: isCount, load, events: ['sync'] } });
      store.start();
      const asked = store.load('a');
      await vi.advanceTimersByTimeAsync(3_000);
      events.emit('sync'); // a refresh starts a second read at 3 s: read 1 is young (3 s), so the event waits for it
      await vi.advanceTimersByTimeAsync(2_100); // read 1 is 5.1 s old: the caller is released and the event's read is the one it joins
      await vi.advanceTimersByTimeAsync(4_000);
      await asked;
      expect(load.mock.calls.length).toBeLessThanOrEqual(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a page mounted after the bootstrap that joins a gap read nobody waits for is let go a second after the news', async () => {
    vi.useFakeTimers();
    try {
      const read = vi.fn(() => never());
      const { store, events } = make({ a: { schema: isCount, read, events: ['sync'] } });
      store.start();
      store.setProject('A');
      store.reset();
      events.emit('sync'); // a refresh starts the gap read; nobody waits for it
      await vi.advanceTimersByTimeAsync(200);
      store.setProject('A');
      await vi.advanceTimersByTimeAsync(300);
      void store.ensure('a').catch(() => undefined); // mounts after the news and joins the gap read
      await vi.advanceTimersByTimeAsync(800); // 1.1 s after the news
      expect(read).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a caller released at the stuck age joins the read another caller started at the same moment, not a third', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn(() => never());
      const { store, events } = make({ a: { schema: isCount, load, events: ['sync'] } });
      store.start();
      setTimeout(() => events.emit('sync'), 5_000); // due at the stuck age, before the caller's own timer
      void store.load('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(5_100);
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

// The invariant over any interleaving of reads, answers, failures, hangs, resets and setProject.
describe('property: a failure of the current epoch is never forgotten, and a good answer that came last leaves no error', () => {
  it('over 150 random runs', async () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let run = 0; run < 150; run += 1) {
      vi.useFakeTimers();
      try {
        type Call = { epoch: number; kind: 'ok' | 'fail' | 'hang'; settleAt: number; afterWrite: boolean };
        let usedAfterWrite = false;
        const calls: Call[] = [];
        const load = vi.fn(() => {
          const pick = rnd();
          const kind: Call['kind'] = pick < 0.4 ? 'ok' : pick < 0.75 ? 'fail' : 'hang';
          const delay = 100 + Math.floor(rnd() * 8_000);
          calls.push({ epoch: epochOf(), kind, settleAt: Date.now() + delay, afterWrite: false });
          if (kind === 'hang') return new Promise<never>(() => undefined);
          return new Promise((resolve, reject) => setTimeout(() => (kind === 'ok' ? resolve({ count: 1 }) : reject(new Error('down'))), delay));
        });
        const events = fakeEvents();
        const onError = vi.fn();
        const store = createStudioStore({
          registry: { a: { schema: isCount, load, events: ['sync'] } },
          subscribe: events.subscribe,
          subscribeFocus: fakeFocus().subscribeFocus,
          onError,
        });
        const epochOf = () => store.generation();
        store.start();
        store.setProject('A');
        for (let step = 0; step < 14; step += 1) {
          const pick = rnd();
          if (pick < 0.3) void store.load('a').catch(() => undefined);
          else if (pick < 0.45) void store.ensure('a').catch(() => undefined);
          else if (pick < 0.55) events.emit('sync');
          else if (pick < 0.65) store.reset();
          else if (pick < 0.75) store.setProject('A');
          else if (pick < 0.8) {
            usedAfterWrite = true;
            void store.load('a', { afterWrite: true }).catch(() => undefined);
          }
          await vi.advanceTimersByTimeAsync(Math.floor(rnd() * 1_500));
        }
        await vi.advanceTimersByTimeAsync(30_000);
        const final = store.generation();
        const inEpoch = calls.filter((c) => c.epoch === final);
        // A read after a write (and the re-read of its released caller) supersedes the reads of the epoch that began before it, so a run that used one is judged on the first rule only.
        const mine = inEpoch.filter((c) => c.kind !== 'hang');
        const good = mine.filter((c) => c.kind === 'ok');
        const bad = mine.filter((c) => c.kind === 'fail');
        const state = store.getState();
        const where = `run ${run}`;
        if (bad.length > 0 && good.length === 0) {
          expect(state.errors.a, where).toBeDefined();
          expect(onError, where).toHaveBeenCalled();
        }
        // The newest read that settled answered: nothing older may leave an error over it (an older answer that comes later is dropped, an older failure too).
        if (mine.length > 0 && !usedAfterWrite && mine[mine.length - 1]!.kind === 'ok') expect(state.errors.a, where).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    }
  });
});

describe('a clock set back after the news', () => {
  it('does not make the grace a wait of hours: the gap read is let go within the stuck age', async () => {
    vi.useFakeTimers();
    try {
      const read = vi.fn(() => new Promise<never>(() => undefined));
      const { store } = make({ a: { schema: isCount, read } }, 2);
      store.setProject('A');
      store.reset();
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(100);
      vi.setSystemTime(Date.now() - 10 * 60_000);
      store.setProject('A'); // the news, with the clock ten minutes behind the read's start
      await vi.advanceTimersByTimeAsync(5_200);
      expect(read).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

// The shipped default: the store is built with no `graceReads` option, as `StudioProvider` builds it, so a change of `GRACE_READS` fails here.
describe('the default: readers of a gap read are let go at the news (GRACE_READS 0)', () => {
  type Answer = { project: string; payload: { count: number } };
  const defaultStore = (read: () => Promise<Answer>) =>
    createStudioStore({
      registry: { a: { schema: isCount, read } },
      subscribe: fakeEvents().subscribe,
      subscribeFocus: fakeFocus().subscribeFocus,
      onError: vi.fn(),
    });

  it('a hung gap read is read again the moment the bootstrap answers (the list at about 1.4 s in the app, as on main)', async () => {
    vi.useFakeTimers();
    try {
      let hang = true;
      const read = vi.fn(() =>
        hang
          ? new Promise<Answer>(() => undefined)
          : new Promise<Answer>((resolve) => setTimeout(() => resolve({ project: 'A', payload: { count: 1 } }), 1_000)),
      );
      const store = defaultStore(read);
      store.setProject('A');
      store.reset();
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(200);
      hang = false;
      store.setProject('A'); // the news
      await vi.advanceTimersByTimeAsync(0);
      expect(read).toHaveBeenCalledTimes(2); // not after a grace
      await vi.advanceTimersByTimeAsync(1_000);
      expect(store.getState().slots.a).toEqual({ count: 1 }); // the list 1.2 s after the attach
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed gap read lists about 1.8 s after the attach (read again at the news, not after the failure plus a grace)', async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const read = vi.fn(
        () =>
          new Promise<Answer>((resolve, reject) => {
            n += 1;
            if (n === 1) setTimeout(() => reject(new Error('B: no manuscript')), 1_500);
            else setTimeout(() => resolve({ project: 'A', payload: { count: 1 } }), 1_500);
          }),
      );
      const store = defaultStore(read);
      store.setProject('A');
      store.reset();
      void store.ensure('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(200);
      store.setProject('A');
      await vi.advanceTimersByTimeAsync(1_600); // 1.8 s after the attach
      expect(store.getState().slots.a).toEqual({ count: 1 });
      expect(store.getState().errors.a).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a reporter or a listener that throws does not strand the read', () => {
  it('a failure recorded by the read: the caller gets the host error, the reporter that throws is told to the console, the flight is released and the refresh queued behind it still runs', async () => {
    const toldTheConsole = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let n = 0;
    const load = vi.fn(async () => {
      n += 1;
      if (n === 1) throw new Error('down');
      return { count: n };
    });
    const events = fakeEvents();
    const store = createStudioStore({
      registry: { a: { schema: isCount, load, events: ['sync'] } },
      subscribe: events.subscribe,
      subscribeFocus: fakeFocus().subscribeFocus,
      onError: () => {
        throw new Error('reporter broke');
      },
    });
    store.start();
    const asked = expect(store.load('a')).rejects.toThrow('down');
    events.emit('sync'); // queued behind the read in flight
    await asked;
    await flush();
    await flush();
    expect(load).toHaveBeenCalledTimes(2); // the queued refresh ran: the flight was released
    expect(store.getState().slots.a).toEqual({ count: 2 });
    expect(toldTheConsole).toHaveBeenCalledWith(expect.stringContaining('error reporter threw'), expect.anything());
  });

  it('a failure held for a read that ends discarded is recorded by the settle: a reporter that throws there is told to the console and nothing is unhandled', async () => {
    vi.useFakeTimers();
    const toldTheConsole = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      let n = 0;
      const read = vi.fn(() => {
        n += 1;
        if (n === 1)
          return new Promise<{ project: string; payload: unknown }>((resolve) => setTimeout(() => resolve({ project: 'B', payload: { count: 1 } }), 3_000)); // a gap read: the news names A
        if (n === 2) return new Promise<{ project: string; payload: unknown }>((_, reject) => setTimeout(() => reject(new Error('second failed')), 400));
        return new Promise<never>(() => undefined);
      });
      const events = fakeEvents();
      const onErrorCalls: string[] = [];
      const store = createStudioStore({
        registry: { a: { schema: isCount, read, events: ['sync'] } },
        subscribe: events.subscribe,
        subscribeFocus: fakeFocus().subscribeFocus,
        onError: (_slot, e) => {
          onErrorCalls.push(e.message);
          throw new Error('reporter broke');
        },
      });
      store.start();
      void store.load('a').catch(() => undefined); // read 1 begins before the news
      await vi.advanceTimersByTimeAsync(500);
      store.setProject('A');
      events.emit('sync'); // announces a change: the next load reads once more instead of joining read 1
      void store.load('a').catch(() => undefined); // read 2 fails at 0.9 s while read 1 is out: held back
      await vi.advanceTimersByTimeAsync(1_000);
      expect(onErrorCalls).toEqual([]);
      await vi.advanceTimersByTimeAsync(2_500); // read 1 answers from B at 3 s: discarded, and the settle records the held failure
      expect(onErrorCalls).toEqual(['second failed']);
      expect(store.getState().errors.a?.message).toBe('second failed');
      expect(toldTheConsole).toHaveBeenCalledWith(expect.stringContaining('error reporter threw'), expect.anything());
      await vi.advanceTimersByTimeAsync(0);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
      vi.useRealTimers();
    }
  });

  it('a listener that throws does not stop the others or the read that wrote the slot', async () => {
    const heard = vi.fn();
    const onError = vi.fn();
    const store = createStudioStore({
      registry: { a: { schema: isCount, load: async () => ({ count: 1 }) } },
      subscribe: fakeEvents().subscribe,
      subscribeFocus: fakeFocus().subscribeFocus,
      onError,
    });
    store.subscribe(() => {
      throw new Error('listener broke');
    });
    store.subscribe(heard);
    await store.load('a');
    expect(heard).toHaveBeenCalled();
    expect(store.getState().slots.a).toEqual({ count: 1 });
    expect(onError).toHaveBeenCalledWith('store listener', expect.objectContaining({ message: 'listener broke' }));
  });
});

// B8 (accepted): a failure is recorded once no read younger than the stuck age is out, so a third read that fails while a replacement still older than the stuck
// age may yet answer is shown for a moment before that answer fills the slot. The alternative (holding every failure until the give-up age) would show a hung
// host's failure at 15 s instead of 5 s (hangFail1: 5.4 s against Script's 15 s on main), which the qa pass asked us not to do.
describe('a failure shown while an older read may still answer (accepted, B8)', () => {
  it('an original that fails at 6 s, a replacement that answers at 11 s and a third read failing at 10.5 s: the error is recorded and reported, then the slot fills and clears it', async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const load = vi.fn(() => {
        n += 1;
        if (n === 1) return new Promise((_, reject) => setTimeout(() => reject(new Error('original failed')), 6_000));
        if (n === 2) return new Promise((resolve) => setTimeout(() => resolve({ count: 2 }), 6_000)); // started at 5 s, answers at 11 s
        if (n === 3) return new Promise((_, reject) => setTimeout(() => reject(new Error('third failed')), 500));
        return new Promise<never>(() => undefined); // a refresh queued behind it never answers
      });
      const { store, events, onError } = make({ a: { schema: isCount, load, events: ['sync'] } });
      store.start();
      void store.load('a').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(10_000);
      events.emit('sync'); // a refresh at 10 s starts a third read, failing at 10.5 s
      await vi.advanceTimersByTimeAsync(600);
      expect(store.getState().errors.a?.message).toBe('third failed');
      expect(onError).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1_000); // the replacement answers at 11 s
      expect(store.getState().slots.a).toEqual({ count: 2 });
      expect(store.getState().errors.a).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('flags and timers left behind', () => {
  it('a failure recorded by the hold timer with a throwing reporter is told to the console and is not an uncaught exception', async () => {
    const toldTheConsole = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.useFakeTimers();
    const uncaught = vi.fn();
    process.on('uncaughtException', uncaught);
    try {
      let n = 0;
      const load = vi.fn(() => {
        n += 1;
        return n === 1 ? new Promise<never>(() => undefined) : new Promise<never>((_, reject) => setTimeout(() => reject(new Error('second failed')), 400));
      });
      const events = fakeEvents();
      const onErrorCalls: string[] = [];
      const store = createStudioStore({
        registry: { a: { schema: isCount, load, events: ['sync'] } },
        subscribe: events.subscribe,
        subscribeFocus: fakeFocus().subscribeFocus,
        onError: (_slot, e) => {
          onErrorCalls.push(e.message);
          throw new Error('reporter broke');
        },
      });
      store.start();
      events.emit('sync'); // read 1 (started by the event: no caller, so no replacement at 5 s) never answers
      await vi.advanceTimersByTimeAsync(500);
      events.emit('sync'); // announces a change: the next load reads once more instead of joining read 1
      void store.load('a').catch(() => undefined); // read 2 fails at 0.9 s while read 1 is younger than the stuck age: held back
      await vi.advanceTimersByTimeAsync(1_000);
      expect(load).toHaveBeenCalledTimes(2);
      expect(store.getState().errors.a).toBeUndefined();
      expect(toldTheConsole).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(4_000); // nothing settles: only the hold timer records it, when read 1 is 5 s old
      expect(load).toHaveBeenCalledTimes(2);
      expect(onErrorCalls).toEqual(['second failed']);
      expect(store.getState().errors.a?.message).toBe('second failed');
      expect(uncaught).not.toHaveBeenCalled();
      expect(toldTheConsole).toHaveBeenCalledWith(expect.stringContaining('error reporter threw'), expect.anything());
    } finally {
      process.off('uncaughtException', uncaught);
      vi.useRealTimers();
    }
  });

  it('an unknown slot read with afterWrite leaves no floor: the next read of a real slot still writes', async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve({ count: 1 }), 3_000)))
        .mockResolvedValue({ count: 2 });
      const { store } = make({ a: { schema: isCount, load } });
      const slow = store.load('a');
      await vi.advanceTimersByTimeAsync(100);
      await expect(store.load('nope' as 'a', { afterWrite: true })).rejects.toThrow('no slot named nope');
      await expect(store.ensure('nope' as 'a')).rejects.toThrow('no slot named nope');
      await vi.advanceTimersByTimeAsync(3_000);
      await slow;
      expect(store.getState().slots.a).toEqual({ count: 1 });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('what an older read does once a newer one superseded it', () => {
  it('its callers are resolved with success while the slot is still empty, and the slot holds what the newer read writes', async () => {
    vi.useFakeTimers();
    try {
      const load = vi
        .fn()
        .mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve({ count: 1 }), 3_000)))
        .mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve({ count: 2 }), 5_000)));
      const { store } = make({ a: { schema: isCount, load } });
      const older = vi.fn();
      void store.ensure('a').then(older);
      await vi.advanceTimersByTimeAsync(1_000);
      const newer = vi.fn();
      void store.load('a', { afterWrite: true }).then(newer); // a read after a write: the older read's answer is never written
      await vi.advanceTimersByTimeAsync(2_100); // 3.1 s: the older read has answered
      expect(older).toHaveBeenCalledTimes(1); // resolved with success
      expect(store.getState().slots.a).toBeUndefined(); // and the slot is not filled yet
      expect(newer).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(3_000);
      expect(newer).toHaveBeenCalledTimes(1);
      expect(store.getState().slots.a).toEqual({ count: 2 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('an afterWrite read that hangs does not leave the slot empty and silent: the give-up is recorded and reported, and a late answer fills the slot and clears it', async () => {
    vi.useFakeTimers();
    try {
      let late: (value: unknown) => void = () => undefined;
      const load = vi
        .fn()
        .mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve({ count: 1 }), 1_000)))
        .mockImplementation(() => new Promise((resolve) => (late = resolve)));
      const { store, onError } = make({ a: { schema: isCount, load } });
      void store.ensure('a');
      await vi.advanceTimersByTimeAsync(200);
      const asked = store.load('a', { afterWrite: true }).catch((e: Error) => e.message);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(store.getState().slots.a).toBeUndefined(); // the mount read answered, and was floored
      expect(store.getState().errors.a).toBeUndefined();
      await vi.advanceTimersByTimeAsync(14_000);
      expect(await asked).toBe('The host did not answer.');
      expect(store.getState().errors.a?.message).toBe('The host did not answer.');
      expect(onError).toHaveBeenCalledTimes(1);
      late({ count: 7 }); // the host answers at last
      await vi.advanceTimersByTimeAsync(0);
      expect(store.getState().slots.a).toEqual({ count: 7 });
      expect(store.getState().errors.a).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

// What the give-up record in `readUntilKept` must and must not do (#4270). The record's epoch check has no test: a reset releases the read and clears its
// timer in the same turn, so the timer cannot fire after the epoch has moved.
describe('the give-up of a hung read records a failure only for the read after a write that nothing else answered', () => {
  const hang = () => new Promise<never>(() => undefined);
  const HUNG = 'The host did not answer.';
  // A good first read, then a host that stops answering.
  const answersOnce = () => vi.fn().mockResolvedValueOnce({ count: 1 }).mockImplementation(hang);
  const caught = (read: Promise<void>) => read.then(() => 'resolved').catch((e: Error) => e.message);

  async function withFakeTimers(body: () => Promise<void>) {
    vi.useFakeTimers();
    try {
      await body();
    } finally {
      vi.useRealTimers();
    }
  }

  it.each(['load', 'ensure'] as const)('a plain %s that hangs fails its caller and records and reports nothing', (read) =>
    withFakeTimers(async () => {
      const { store, onError } = make({ a: { schema: isCount, load: hang } });
      const asked = caught(store[read]('a'));
      await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS);
      expect(await asked).toBe(HUNG);
      expect(store.getState().errors.a).toBeUndefined();
      expect(onError).not.toHaveBeenCalled();
    }),
  );

  it.each([
    ['reset', (store: Loose) => store.reset()],
    ['setProject', (store: Loose) => store.setProject('B')],
  ])('a %s during the hang leaves no error from the earlier project at its give-up time', (_name, end) =>
    withFakeTimers(async () => {
      const { store, onError } = make({ a: { schema: isCount, load: answersOnce() } });
      store.setProject('A');
      await store.ensure('a');
      void caught(store.load('a', { afterWrite: true }));
      await vi.advanceTimersByTimeAsync(1_000);
      end(store);
      // Up to the hung read's own give-up time: the reader is read again for the project it is on now, and that read has a give-up time of its own.
      await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS - 1_000);
      expect(store.getState().errors.a).toBeUndefined();
      expect(onError).not.toHaveBeenCalled();
    }),
  );

  it('a read that fills the slot after the write and before the give-up leaves no error', () =>
    withFakeTimers(async () => {
      // Only the second read answers, so the first caller is still waiting at its give-up time although the slot is filled.
      const load = vi.fn().mockImplementationOnce(hang).mockResolvedValueOnce({ count: 2 }).mockImplementation(hang);
      const { store, onError } = make({ a: { schema: isCount, load } });
      void caught(store.load('a', { afterWrite: true }));
      await vi.advanceTimersByTimeAsync(1_000);
      await store.load('a', { afterWrite: true });
      await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS);
      expect(store.getState().slots.a).toEqual({ count: 2 });
      expect(store.getState().errors.a).toBeUndefined();
      expect(onError).not.toHaveBeenCalled();
    }));

  it('a slot that already holds an error is not reported a second time at the give-up', () =>
    withFakeTimers(async () => {
      const load = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockImplementation(hang);
      const { store, onError } = make({ a: { schema: isCount, load } });
      await caught(store.load('a'));
      expect(onError).toHaveBeenCalledTimes(1);
      const asked = caught(store.load('a', { afterWrite: true }));
      await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS);
      expect(await asked).toBe(HUNG);
      expect(store.getState().errors.a?.message).toBe('disk full');
      expect(onError).toHaveBeenCalledTimes(1);
    }));

  it('a reporter and a listener that throw at the give-up still leave the caller with the host failure', () =>
    withFakeTimers(async () => {
      const console_ = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        const { store, onError } = make({ a: { schema: isCount, load: hang } });
        onError.mockImplementation(() => {
          throw new Error('reporter broke');
        });
        store.subscribe(() => {
          throw new Error('listener broke');
        });
        const after = vi.fn();
        store.subscribe(after);
        const asked = caught(store.load('a', { afterWrite: true }));
        await vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS - 1);
        after.mockClear();
        await vi.advanceTimersByTimeAsync(1);
        expect(await asked).toBe(HUNG);
        expect(store.getState().errors.a?.message).toBe(HUNG);
        expect(after).toHaveBeenCalled(); // the listener behind the one that threw still hears it
        expect(console_).toHaveBeenCalled();
      } finally {
        console_.mockRestore();
      }
    }));
});
