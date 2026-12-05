/**
 * A gesture is what any input device turns into once normalised (docs/architecture/studio-shell-and-registries.md): the same shape whether it
 * came from a key, a MIDI note/CC or an HID button. `code` is `KeyboardEvent.code` for a keyboard gesture:
 * the physical key, stable across keyboard layouts, never the character it types (`event.key` would move on a
 * German keyboard).
 */
export type GestureSource = 'keyboard' | 'midi' | 'hid';

/** A held modifier on a resolved, comparable gesture. */
export type ModifierKey = 'Alt' | 'Ctrl' | 'Meta' | 'Shift';

/** A modifier as written in a catalog default: `Mod` is a placeholder docs/architecture/studio-shell-and-registries.md resolves to `Meta` on macOS and
 * `Ctrl` elsewhere, so one default reads right on every platform. `resolveGesture` turns it into a `Gesture`. */
type DefaultModifierKey = ModifierKey | 'Mod';

export type Gesture = {
  source: GestureSource;
  code: string;
  modifiers: ModifierKey[];
};

/** A catalog default, written with `Mod` where the platform default should follow it. */
export type DefaultGesture = {
  source: GestureSource;
  code: string;
  modifiers: DefaultModifierKey[];
};

const MODIFIER_ORDER: readonly ModifierKey[] = ['Alt', 'Ctrl', 'Meta', 'Shift'];

function sortModifiers(modifiers: readonly ModifierKey[]): ModifierKey[] {
  return [...new Set(modifiers)].sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b));
}

/** Builds a resolved gesture with its modifiers in one stable order, so two gestures built from the same set in a
 * different order still compare and serialise equal. */
export function gesture(source: GestureSource, code: string, modifiers: readonly ModifierKey[] = []): Gesture {
  return { source, code, modifiers: sortModifiers(modifiers) };
}

/** `Mod` -> `Meta` on macOS, `Ctrl` elsewhere. `isMac` is a parameter, not a `navigator` read, so
 * this stays pure and testable; `keymap.ts` supplies the real platform at call time. */
export function resolveGesture(def: DefaultGesture, isMac: boolean): Gesture {
  const modifiers = def.modifiers.map((modifier) => (modifier === 'Mod' ? (isMac ? 'Meta' : 'Ctrl') : modifier)) as ModifierKey[];
  return gesture(def.source, def.code, modifiers);
}

/**
 * The stable string a gesture serialises to: `Alt+ArrowLeft`, `midi:cc/1/64`,
 * `hid:<vid>:<pid>/<button>`. Two gestures bind the same physical input iff their serialisation is equal - this is
 * the lookup and conflict key everywhere else in `src/input/` compares gestures.
 */
export function serializeGesture(g: Gesture): string {
  if (g.source !== 'keyboard') return `${g.source}:${g.code}`;
  return [...sortModifiers(g.modifiers), g.code].join('+');
}

type KeyboardModifierState = { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean };

/**
 * Whether a key down would insert text into a field that takes it: a single character with no Ctrl, Alt or Meta held, a dead key (it starts an accented character), and an AltGr character (Windows
 * sends it as Ctrl+Alt, with `AltGraph` set). Enter, Escape, the F keys and PageDown insert nothing. What a text box keeps from the Booth's take keys (`takeKeys.ts`).
 */
export function insertsText(event: KeyboardModifierState & { key: string; getModifierState?: (key: string) => boolean }): boolean {
  if (event.key === 'Dead') return true;
  if (event.key.length !== 1 || event.metaKey) return false;
  if (event.getModifierState?.('AltGraph')) return true;
  return !event.ctrlKey && !event.altKey;
}

/** Turns a live `KeyboardEvent` (or a fake with the same four flags) into a resolved keyboard `Gesture`. */
export function gestureFromKeyboardEvent(event: KeyboardModifierState & { code: string }): Gesture {
  const modifiers: ModifierKey[] = [];
  if (event.altKey) modifiers.push('Alt');
  if (event.ctrlKey) modifiers.push('Ctrl');
  if (event.metaKey) modifiers.push('Meta');
  if (event.shiftKey) modifiers.push('Shift');
  return gesture('keyboard', event.code, modifiers);
}

const MODIFIER_KEYS: ReadonlySet<string> = new Set(['Alt', 'Ctrl', 'Meta', 'Shift']);

/**
 * The inverse of `serializeGesture` (the Keyboard & pedals recorder): turns a stored `Keymap.overrides`
 * binding back into a `Gesture`. Throws on a string this app never produced (a hand-edited settings file, a future
 * app's gesture this version does not understand) - `keymapFromBindings` catches that per binding, so one bad entry
 * falls back to that command's default instead of failing every other override.
 */
export function deserializeGesture(text: string): Gesture {
  const colon = text.indexOf(':');
  if (colon !== -1 && (text.startsWith('midi:') || text.startsWith('hid:'))) {
    return gesture(text.slice(0, colon) as GestureSource, text.slice(colon + 1));
  }
  const parts = text.split('+');
  const code = parts.pop();
  if (!code) throw new Error(`deserializeGesture: "${text}" has no key code`);
  const modifiers = parts.map((part) => {
    if (!MODIFIER_KEYS.has(part)) throw new Error(`deserializeGesture: "${text}" has an unknown modifier "${part}"`);
    return part as ModifierKey;
  });
  return gesture('keyboard', code, modifiers);
}
