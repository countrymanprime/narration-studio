// One thing plays at a time (#4139): every player on a page registers how to stop itself, and whoever is about to play says so, which stops the
// others. It covers what plays in the app and what a player asked the DAW to play (a take's preview, an effect's Compare).

/** Stops one player. It answers a promise only when the one about to play has to wait for the stop to land (a DAW that shares its transport). */
type Stop = () => void | Promise<unknown>;

const players = new Set<Stop>();

/** Registers a player; returns the way to unregister. */
export function onPlayStart(stop: Stop): () => void {
  players.add(stop);
  return () => void players.delete(stop);
}

/** Something is about to play: stops every player but `own`. Answers a promise only when a stop has to be waited for, so a play is not held otherwise. */
export function startingPlay(own?: Stop): Promise<unknown> | undefined {
  const waits: Promise<unknown>[] = [];
  for (const stop of [...players]) {
    if (stop === own) continue;
    try {
      const done = stop();
      if (done) waits.push(done);
    } catch {
      // One player's failing stop must not keep another from playing.
    }
  }
  return waits.length ? Promise.allSettled(waits) : undefined;
}
