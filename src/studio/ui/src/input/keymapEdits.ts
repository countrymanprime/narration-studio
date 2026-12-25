import type { CommandDescriptor, CommandId } from './commands.catalog';
import { findConflicts } from './findConflicts';
import { serializeGesture, type Gesture } from './gestures';
import { gestureKeys } from './hints';
import { nameList } from '../plural';
import type { Keymap } from './keymap';

// Every change the shortcut recorder makes to the keymap, and how each is worded. No edit here leaves two commands that run
// together on one key (#4421): a key another command holds is moved off it in the same edit.

export const keyName = (gesture: Gesture): string => gestureKeys(gesture).join(' + ');

/** Every one of them in a sentence, however many: a key that goes is always named. */
export const listOf = (words: readonly string[]): string => nameList(words, 'key', words.length);

const same = (a: Gesture, b: Gesture) => serializeGesture(a) === serializeGesture(b);
export const has = (gestures: readonly Gesture[], gesture: Gesture): boolean => gestures.some((bound) => same(bound, gesture));
const without = (gestures: readonly Gesture[], gone: readonly Gesture[]) => gestures.filter((bound) => !has(gone, bound));

/** The commands `gesture` on `commandId` would clash with: those that hold it and can run at the same time (`findConflicts`). */
export function holdersOf(catalog: readonly CommandDescriptor[], keymap: Keymap, commandId: CommandId, gesture: Gesture): CommandDescriptor[] {
  const candidate: Keymap = { ...keymap, [commandId]: [...(keymap[commandId] ?? []), gesture] };
  return findConflicts(catalog, candidate)
    .filter((conflict) => conflict.gesture === serializeGesture(gesture) && conflict.commands.includes(commandId))
    .flatMap((conflict) => catalog.find((entry) => entry.id === conflict.commands.find((id) => id !== commandId)) ?? []);
}

/** Gives `commandId` exactly `gestures`, taking each of them off every command that would clash. */
export function setKeys(catalog: readonly CommandDescriptor[], keymap: Keymap, commandId: CommandId, gestures: readonly Gesture[]): Keymap {
  const next: Keymap = { ...keymap, [commandId]: [...gestures] };
  for (const gesture of gestures)
    for (const holder of holdersOf(catalog, keymap, commandId, gesture)) next[holder.id] = without(next[holder.id] ?? [], [gesture]);
  return next;
}

/** Adds one key, keeping the command's others (`setKeys` moves it off whatever held it). */
export function addKey(catalog: readonly CommandDescriptor[], keymap: Keymap, commandId: CommandId, gesture: Gesture): Keymap {
  return setKeys(catalog, keymap, commandId, [...without(keymap[commandId] ?? [], [gesture]), gesture]);
}

export function removeKey(keymap: Keymap, commandId: CommandId, gesture: Gesture): Keymap {
  return { ...keymap, [commandId]: without(keymap[commandId] ?? [], [gesture]) };
}

// Keys Windows takes for itself, so the app never sees them.
export function isWindowsKey(gesture: Gesture): boolean {
  if (gesture.source !== 'keyboard') return false;
  if (gesture.modifiers.includes('Meta')) return true;
  return gesture.modifiers.length === 1 && gesture.modifiers[0] === 'Alt' && ['F4', 'Space', 'Tab'].includes(gesture.code);
}

/** What an edit did, in the page's words: what each key now runs or no longer runs, and every command left with none. */
export function describeChange(catalog: readonly CommandDescriptor[], before: Keymap, after: Keymap): string {
  const sentences: string[] = [];
  const emptied: string[] = [];
  const lost: string[] = [];
  for (const command of catalog) {
    const was = before[command.id] ?? [];
    const is = after[command.id] ?? [];
    const gained = without(is, was);
    const gone = without(was, is);
    if (gained.length > 0) sentences.push(`${listOf(gained.map(keyName))} now ${gained.length === 1 ? 'runs' : 'run'} ${command.label}.`);
    if (gone.length === 0) continue;
    if (is.length === 0) emptied.push(`${command.label} has no key.`);
    else lost.push(`${listOf(gone.map(keyName))} no longer ${gone.length === 1 ? 'runs' : 'run'} ${command.label}.`);
  }
  return [...sentences, ...lost, ...emptied].join(' ') || 'Keyboard shortcut saved.';
}
