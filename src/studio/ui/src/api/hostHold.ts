import type { NarrationApi } from '../types';
import { parseDawLatency } from './dawLatency';

/** The host calls a busy host answers late at launch (#4303): the track list and the chapter links, which parse the saved project. */
const HELD_HOST_CALLS: readonly string[] = ['tracksLive', 'chapterTrackLinks', 'chapterTrackMapList'];

/**
 * The mock api with the track and link reads held for a while before they answer (`?mockHostHold=12s`; mock builds only), as a host that is busy at launch
 * answers them: the binding itself is late, which is what the page's own limit used to turn into an error (#4303). It holds the call and answers what the mock
 * answers; `?mockDawLatency=` models REAPER's slowness behind the host, this models the host's. A duration is a Go duration, parsed as the latency profile's.
 */
export function withHostHold(api: NarrationApi, hold: string | null): NarrationApi {
  const ms = hold ? parseDawLatency(hold).delay : 0;
  if (ms <= 0) return api;
  return new Proxy(api, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof property !== 'string' || typeof value !== 'function' || !HELD_HOST_CALLS.includes(property)) return value;
      return (...args: unknown[]) => new Promise((resolve, reject) => setTimeout(() => Promise.resolve(value.apply(target, args)).then(resolve, reject), ms));
    },
  });
}
