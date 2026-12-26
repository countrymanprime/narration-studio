import type { GuideProperty } from '../../types';

// The rows of the properties table while an entry is being edited. A row has an id of its own, because its name is the thing the
// narrator is typing into: keying a row by its name would remount its field on every keystroke and drop the caret.
export type DraftProperty = { id: number; key: string; value: string };

export const draftFrom = (properties: GuideProperty[]): DraftProperty[] => properties.map((property, index) => ({ id: index, ...property }));

export function addDraftRow(rows: DraftProperty[]): DraftProperty[] {
  const id = rows.reduce((highest, row) => Math.max(highest, row.id), -1) + 1;
  return [...rows, { id, key: '', value: '' }];
}

export const removeDraftRow = (rows: DraftProperty[], id: number): DraftProperty[] => rows.filter((row) => row.id !== id);

export const updateDraftRow = (rows: DraftProperty[], id: number, change: Partial<Pick<DraftProperty, 'key' | 'value'>>): DraftProperty[] =>
  rows.map((row) => (row.id === id ? { ...row, ...change } : row));

/** Moves a row one place up (-1) or down (1). A row already at that end stays where it is. */
export function moveDraftRow(rows: DraftProperty[], id: number, direction: -1 | 1): DraftProperty[] {
  const from = rows.findIndex((row) => row.id === id);
  const to = from + direction;
  if (from === -1 || to < 0 || to >= rows.length) return rows;
  const moved = [...rows];
  [moved[from], moved[to]] = [moved[to], moved[from]];
  return moved;
}

/** What a Save sends: names and values trimmed, and a row left completely blank dropped (the narrator added it and changed their mind). */
export const propertiesFrom = (rows: DraftProperty[]): GuideProperty[] =>
  rows.map((row) => ({ key: row.key.trim(), value: row.value.trim() })).filter((row) => row.key !== '' || row.value !== '');

/** The three properties a character's panel draws as fields of their own, under the mock's labels; the Script rail reads the same keys. */
export const TALK_FIELDS = [
  { key: 'says', label: 'How they talk' },
  { key: 'does', label: 'How they act' },
  { key: 'knows', label: 'What they know' },
] as const;
type TalkKey = (typeof TALK_FIELDS)[number]['key'];
export type TalkDraft = Record<TalkKey, string>;
export const NO_TALK: TalkDraft = { says: '', does: '', knows: '' };

const talkKeyOf = (key: string): TalkKey | undefined => TALK_FIELDS.find((field) => field.key === key.trim().toLowerCase())?.key;

/** Pulls the three out of a character's properties: the rest keep their order, and a key written twice keeps its first value. */
export function splitTalk(properties: GuideProperty[]): { rest: GuideProperty[]; talk: TalkDraft } {
  const talk = { ...NO_TALK };
  const seen = new Set<TalkKey>();
  const rest: GuideProperty[] = [];
  for (const property of properties) {
    const key = talkKeyOf(property.key);
    if (!key) rest.push(property);
    else if (!seen.has(key)) {
      seen.add(key);
      talk[key] = property.value;
    }
  }
  return { rest, talk };
}

/** The properties a Save sends: the others as the narrator ordered them, then the three that have text, under their own keys. */
export const withTalk = (rest: GuideProperty[], talk: TalkDraft): GuideProperty[] => [
  ...rest,
  ...TALK_FIELDS.flatMap(({ key }) => (talk[key].trim() ? [{ key, value: talk[key].trim() }] : [])),
];

/**
 * The first thing wrong with the rows, in words the narrator can act on, and the row it is about, or nothing. The sidecar refuses the same two cases. A character's
 * rows may not reuse a key the panel already draws as a field.
 */
export function findPropertyProblem(rows: DraftProperty[], reserved = false): { row: number; text: string } | undefined {
  const seen = new Set<string>();
  const kept = rows.filter((row) => row.key.trim() !== '' || row.value.trim() !== '');
  for (const [index, row] of kept.entries()) {
    const key = row.key.trim();
    const at = (text: string) => ({ row: row.id, text });
    if (key === '') return at(`Give property ${index + 1} a name, or clear its value.`);
    const field = reserved ? TALK_FIELDS.find((talk) => talk.key === key.toLowerCase()) : undefined;
    if (field) return at(`“${key}” is the ${field.label} field above. Write it there.`);
    if (seen.has(key.toLowerCase())) return at(`Two properties are named “${key}”. Give each a different name.`);
    seen.add(key.toLowerCase());
  }
  return undefined;
}

export const propertyProblem = (rows: DraftProperty[], reserved = false): string | undefined => findPropertyProblem(rows, reserved)?.text;

export const sameProperties = (left: GuideProperty[], right: GuideProperty[]): boolean =>
  left.length === right.length && left.every((property, index) => property.key === right[index].key && property.value === right[index].value);
