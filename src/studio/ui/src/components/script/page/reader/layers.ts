// The layers a paragraph draws over its own text: the narrator's marks, Story Bible names, the speaker of each
// quoted phrase and the matches of Find. They only wrap pieces of the text, so the paragraph's text is the same with or
// without them. The pieces come from one interval compositor in the style of the old reader's `manuscript/annotations.ts`
// (a layer boundary splits a piece, the shorter layer is the inner one and owns the click); that file is the Booth's until its swap
// (SNO-10) deletes it, so the idea is copied here rather than imported.

import type { ManuscriptParagraph } from '../../../../api/contracts/manuscript';
import type { Mark, MarkColour, MarkStyle, MarkType } from '../../../../api/contracts/marks';
import type { GuideDialogueCue, GuideEntity } from '../../../../api/contracts/storyBible';
import { entryColour, speakerColour, type EntityColour } from '../../../../kinds/entityColour';
import type { GuideType } from '../../../../types';
import { clamp } from '../../../../clamp';
import { cueSpeakerEntries } from '../../../manuscript/dialogueCues.selectors';
import { mentionsIn, phrasesOf, type Phrase } from '../data/script.selectors';

type Span = { start: number; end: number };

type MarkLayer = Span & {
  kind: 'mark';
  id: string;
  colour: MarkColour;
  style: MarkStyle;
  /** A question: its end carries a query sign. */
  ask: boolean;
  /** A note with text: its end carries a note sign. */
  note: boolean;
  name: string;
};
/** A Story Bible name in the text; `colour` is its entry type's (`entryColour`), the same on every page. */
type NameLayer = Span & { kind: 'name'; entryId: string; entryKind: string; colour: EntityColour };
type FindLayer = Span & { kind: 'find'; current: boolean };
export type PhraseLayer = Span & {
  kind: 'phrase';
  cueId: string;
  speakerId: string | null;
  /** The speaker entry's own colour (`speakerColour`, D6); null when no entry speaks, which draws the neutral dashed chip. */
  colour: EntityColour | null;
  /** The speaker was suggested by the local model (`Phrase.reason`): the chip says so, since such a line is the one to check hardest. */
  byModel?: boolean;
  /** The speaker's name, or `?` when none is known. */
  label: string;
  state: Phrase['state'];
};
export type Layer = MarkLayer | NameLayer | FindLayer | PhraseLayer;

/** A piece of the paragraph's text, the layers that cover it from the outermost to the innermost, and the phrase it opens. */
export type LayerPiece = { start: number; text: string; layers: Layer[]; chipFor?: PhraseLayer };

/** Phrases are outermost, so a click on a mark or a name inside a quote reaches the mark; find matches are innermost. */
const RANK: Record<Layer['kind'], number> = { phrase: 0, name: 1, mark: 2, find: 3 };

const layerId = (layer: Layer): string => {
  switch (layer.kind) {
    case 'mark':
      return layer.id;
    case 'name':
      return layer.entryId;
    case 'phrase':
      return layer.cueId;
    case 'find':
      return '';
  }
};

/**
 * Splits `text` at every layer boundary. Offsets outside the text are clamped to it, and a layer that is then empty (or has a
 * non-numeric offset) is dropped, so the pieces always rebuild the text.
 */
export function composeLayers(text: string, layers: readonly Layer[]): LayerPiece[] {
  const inside = layers
    .map((layer) => ({ layer, start: clamp(layer.start, 0, text.length), end: clamp(layer.end, 0, text.length) }))
    .filter(({ start, end }) => start < end);
  const points = [...new Set([0, text.length, ...inside.flatMap(({ start, end }) => [start, end])])].sort((a, b) => a - b);
  const opened = new Set<string>();
  return points.slice(0, -1).flatMap((start, i) => {
    const end = points[i + 1];
    const covering = inside
      .filter((bounds) => bounds.start <= start && bounds.end >= end)
      .sort((a, b) => RANK[a.layer.kind] - RANK[b.layer.kind] || b.end - b.start - (a.end - a.start) || layerId(a.layer).localeCompare(layerId(b.layer)));
    const chip = covering.find(({ layer, start: from }) => layer.kind === 'phrase' && from === start && !opened.has(layer.cueId));
    if (chip?.layer.kind === 'phrase') opened.add(chip.layer.cueId);
    const piece: LayerPiece = { start, text: text.slice(start, end), layers: covering.map((bounds) => bounds.layer) };
    if (chip?.layer.kind === 'phrase') piece.chipFor = chip.layer;
    return piece.text ? [piece] : [];
  });
}

/** What a paragraph's layers are drawn from. */
export type LayerSources = {
  marks: readonly Mark[];
  markTypes: readonly MarkType[];
  entries: readonly GuideEntity[];
  cues: readonly GuideDialogueCue[];
  /** The Story Bible's types, which decide the colour of a name and of a speaker. */
  types: readonly GuideType[];
};

export type LayerIndex = {
  sources: LayerSources;
  marksBy: ReadonlyMap<string, Mark[]>;
};

const pushTo = <T>(map: Map<string, T[]>, key: string, value: T): void => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

/** Groups the marks by paragraph once, so drawing a paragraph does not scan every mark of the book. */
export function buildLayerIndex(sources: LayerSources): LayerIndex {
  const marksBy = new Map<string, Mark[]>();
  sources.marks.forEach((mark) => !mark.stale && pushTo(marksBy, mark.paragraphId, mark));
  return { sources, marksBy };
}

const markLayer = (types: readonly MarkType[], mark: Mark): MarkLayer => {
  const type = types.find((candidate) => candidate.key === mark.type);
  return {
    kind: 'mark',
    id: mark.id,
    start: mark.start,
    end: mark.end,
    colour: type?.colour ?? 'copper',
    style: type?.style ?? 'highlight',
    ask: type?.asks ?? false,
    note: !(type?.asks ?? false) && mark.text.trim() !== '',
    name: type?.name ?? mark.type,
  };
};

const phraseLayer = (types: readonly GuideType[], phrase: Phrase): PhraseLayer => ({
  kind: 'phrase',
  cueId: phrase.cueId,
  start: phrase.start,
  end: phrase.end,
  speakerId: phrase.speaker?.id ?? null,
  colour: speakerColour(types, phrase.speaker ? { category: phrase.speaker.category, speakerColor: phrase.speaker.speaker_color } : undefined),
  label: phrase.state === 'narration' ? 'Narration' : (phrase.speaker?.canonical_name ?? '?'),
  state: phrase.state,
  ...(phrase.reason ? { byModel: true } : {}),
});

/** Every layer one paragraph draws except Find, which the reader adds from its matches. */
export function paragraphLayers(index: LayerIndex, paragraph: Pick<ManuscriptParagraph, 'id' | 'chapterId' | 'text'>): Layer[] {
  const { markTypes, entries, cues, types } = index.sources;
  const entryKind = new Map(entries.map((entry) => [entry.id, entry.category]));
  return [
    ...(index.marksBy.get(paragraph.id) ?? []).map((mark) => markLayer(markTypes, mark)),
    ...mentionsIn(entries, paragraph.text).map((m): NameLayer => {
      const kind = entryKind.get(m.entryId) ?? '';
      return { kind: 'name', entryId: m.entryId, entryKind: kind, colour: entryColour(types, kind), start: m.start, end: m.end };
    }),
    ...phrasesOf(cues, cueSpeakerEntries(entries, types), paragraph).map((phrase) => phraseLayer(types, phrase)),
  ];
}
