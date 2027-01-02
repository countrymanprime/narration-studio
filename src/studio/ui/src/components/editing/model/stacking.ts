/**
 * Putting stacked retries back. A stacked passage's later reads sit on the first read's spot; un-stacking puts each take back at the offset
 * recorded when it was stacked, and the audio that follows moves out again. Pure functions of the passages passed in; the host, the DAW and
 * the confirmation dialog are not here (SNE-7, DQ-7).
 */

/** A read of a passage: seconds into the chapter and how long it lasts. */
export interface StackTake {
  id: string;
  start: number;
  len: number;
}

/** What stacking recorded: the take the others sit on, and how far each moved take was from it when it was recorded (seconds). */
interface StackRecord {
  base: string;
  offsets: Readonly<Record<string, number>>;
}

export interface StackPassage {
  id: string;
  chapterId: string;
  /** A take has been kept: nothing is un-stacked after that. */
  kept: boolean;
  takes: readonly StackTake[];
  stack?: StackRecord;
}

/** One take moving: where it was, where it goes. */
interface StackMove {
  takeId: string;
  from: number;
  to: number;
  len: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** The first read: the take that begins first. It stays where it is and the others sit on it. */
export const baseTake = (p: Pick<StackPassage, 'takes'>): StackTake => p.takes.reduce((a, t) => (t.start < a.start ? t : a), p.takes[0]);
const passageStart = (p: Pick<StackPassage, 'takes'>): number => Math.min(...p.takes.map((t) => t.start));
/** Where the passage's audio ends: the end of its last take. */
const passageEnd = (p: Pick<StackPassage, 'takes'>): number => Math.max(...p.takes.map((t) => t.start + t.len));

/** Takes that sit on the first read's spot because they were stacked. */
const stackedTakes = (p: StackPassage): StackTake[] => p.takes.filter((t) => !!p.stack && t.id in p.stack.offsets);
export const isStacked = (p: StackPassage): boolean => stackedTakes(p).length > 0;
/** Takes go back to where they were recorded while no take is kept. */
export const canUnstack = (p: StackPassage): boolean => !p.kept && isStacked(p);

export interface StackGeometry {
  passage: StackPassage;
  base: StackTake;
  moves: StackMove[];
  /** The span the takes cover before and after the change. */
  before: { start: number; end: number };
  after: { start: number; end: number };
  /** Seconds the audio that follows moves out. */
  shift: number;
}

/** Where the stacked takes named (all of them by default) go back to: the first read's start plus the offset recorded when they were stacked. */
export function unstackGeometry(p: StackPassage, ids: readonly string[] = stackedTakes(p).map((t) => t.id)): StackGeometry {
  const base = baseTake(p);
  const moves = p.takes
    .filter((t) => ids.includes(t.id))
    .map((t) => ({ takeId: t.id, from: round1(t.start), to: round1(base.start + (p.stack?.offsets[t.id] ?? 0)), len: t.len }));
  const dest = (t: StackTake): number => moves.find((m) => m.takeId === t.id)?.to ?? t.start;
  const e0 = round1(passageEnd(p));
  const e1 = round1(Math.max(...p.takes.map((t) => dest(t) + t.len)));
  const start = round1(passageStart(p));
  return { passage: p, base, moves, before: { start, end: e0 }, after: { start, end: e1 }, shift: round1(e1 - e0) };
}

export interface StackPlan {
  /** The passages that move, in time order, each placed where the ones before it left it. */
  groups: StackGeometry[];
  /** Takes that move, summed. */
  takes: number;
  /** Seconds the audio that follows moves, summed. */
  shift: number;
}

/** The takes of a passage moved by `delta`, rounded and never before the chapter starts. */
const moveBy = (p: StackPassage, delta: number): StackPassage => ({
  ...p,
  takes: p.takes.map((t) => ({ ...t, start: round1(Math.max(0, t.start + delta)) })),
});

/**
 * What un-stacking these passages does. They are planned in time order, each starting from the positions after the one before it has moved,
 * so the numbers add up and no two passages overlap. Passages that cannot be un-stacked are left out.
 */
export function unstackPlanOf(passages: readonly StackPassage[], ids?: readonly string[]): StackPlan {
  let ahead = 0;
  const groups: StackGeometry[] = [];
  for (const raw of passages.filter(canUnstack).sort((a, b) => passageStart(a) - passageStart(b))) {
    const g = unstackGeometry(ahead === 0 ? raw : moveBy(raw, ahead), ids);
    if (!g.moves.length) continue;
    groups.push(g);
    ahead += g.shift;
  }
  return {
    groups,
    takes: groups.reduce((n, g) => n + g.moves.length, 0),
    shift: round1(groups.reduce((a, g) => a + g.shift, 0)),
  };
}
