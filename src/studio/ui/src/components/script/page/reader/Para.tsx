import { Fragment, memo, type MouseEvent, type ReactNode } from 'react';
import { SUGGESTED_BY_MODEL } from '../../../manuscript/dialogueCues.selectors';
import type { ManuscriptParagraph } from '../../../../api/contracts/manuscript';
import { kindChipColors, kindDef, type KindId } from '../../../../kinds/kindMap';
import { kindMarkStyle } from '../../../../kinds/markStyle';
import { composeLayers, type Layer, type PhraseLayer } from './layers';
import { markStyle } from './markStyles';
import { planTints, type TintRank } from '../../../primitives/tintStack';
import { CHANGE_HIGHLIGHT_CLASSES } from '../../../primitives/changeHighlight';
import { HIT_AREA } from '../../../primitives/hitArea';

export type FindRange = { start: number; end: number };

export type ParaProps = {
  paragraph: ManuscriptParagraph;
  /** Marks, flagged words, name mentions and speaker phrases of this paragraph; keep it the same array until one changes. */
  layers: readonly Layer[];
  /** The Find matches in this paragraph, and which of them is the current one (-1 for none). */
  find?: readonly FindRange[];
  findCurrent?: number;
  /** The selected mark, when it is in this paragraph. */
  activeMarkId?: string | null;
  /** Pulses the line: the narrator has just arrived at it. */
  flash?: boolean;
  /** The bookmark ribbons, drawn in the left gutter. With no slot the gutter is empty. */
  renderGutter?: (paragraph: ManuscriptParagraph) => ReactNode;
  /** A click on a speaker chip, with the chip's rectangle for the picker to anchor to. */
  onPickSpeaker?: (cueId: string, anchor: DOMRect) => void;
};

const NO_FIND: readonly FindRange[] = [];

/** The registry kind a speaker chip is drawn as (D6): a confirmed speaker in its entry's colour, a suggested one dashed, an unknown one neutral and dashed. */
const CHIP_KIND: Record<PhraseLayer['state'], KindId> = { confirmed: 'speaker', suggested: 'speaker-suggested', unknown: 'speaker-unknown' };

const STATE_WORDS: Record<PhraseLayer['state'], string> = { confirmed: 'confirmed', suggested: 'suggested', unknown: 'unknown' };

/** The speaker chip at the start of a quoted phrase. It draws its label from an attribute, so the paragraph's text is unchanged. */
function Chip({ phrase, onPick }: { phrase: PhraseLayer; onPick?: ParaProps['onPickSpeaker'] }) {
  const click = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    onPick?.(phrase.cueId, event.currentTarget.getBoundingClientRect());
  };
  const kind = CHIP_KIND[phrase.state];
  const colours = kindChipColors(kind, phrase.colour ?? undefined);
  // A local model's suggestion is told apart from the search's own without opening it: in the chip's name and its tooltip.
  const how = phrase.byModel ? SUGGESTED_BY_MODEL.toLowerCase() : STATE_WORDS[phrase.state];
  const name = phrase.state === 'unknown' ? 'speaker unknown' : `${phrase.label}, ${how}`;
  return (
    // native-control-ok: the chip is an inline label in running text, with no box of its own; Button and IconButton draw a bordered control
    <button
      type="button"
      data-chip={phrase.cueId}
      data-state={phrase.state}
      data-label={phrase.label}
      title={phrase.byModel ? SUGGESTED_BY_MODEL : undefined}
      aria-label={`Speaker: ${name}. Change speaker`}
      onClick={click}
      // The chip is drawn 23 px tall in the 0.7 em line; presses land in a 24 px box around it (alignment audit R3SC-8).
      className={`${HIT_AREA} mr-1 inline-block cursor-pointer rounded-sm border px-1 align-baseline text-[0.7em] leading-[1.5] font-semibold select-none before:content-[attr(data-label)] focus-visible:outline-2 focus-visible:outline-[var(--focus)]`}
      style={{
        background: colours.fill,
        color: colours.text,
        borderStyle: kindDef(kind).dashed ? 'dashed' : 'solid',
        borderColor: kindDef(kind).dashed ? colours.line : 'transparent',
      }}
    />
  );
}

/** The fill a layer draws behind its words, for `planTints`: a phrase draws none, a mark only in the highlight style. */
const tintRank = (layer: Layer): TintRank | null => {
  if (layer.kind === 'phrase') return null;
  return layer.kind === 'mark' && layer.style !== 'highlight' ? null : layer.kind;
};

/** How far under the text a highlight's stand-in line goes: a step under each line already there, and never into the next line of text. */
const fallbackOffset = (linesTaken: number): number => Math.min(3 + 3 * linesTaken, 9);

/** A mark drawn as a line under the words, at the offset a fallback line starts from. */
const isUnderline = (layer: Layer): boolean => layer.kind === 'mark' && layer.style !== 'highlight' && layer.style !== 'box';

type Stack = { paints: boolean; plainText: boolean; faintPlain: boolean; linesTaken: number };

function wrap(layer: Layer, node: ReactNode, activeMarkId: string | null | undefined, stack: Stack): ReactNode {
  const { paints, plainText, faintPlain, linesTaken } = stack;
  switch (layer.kind) {
    case 'phrase':
      return (
        <span data-ph={layer.cueId} data-spk={layer.speakerId ?? ''} data-state={layer.state}>
          {node}
        </span>
      );
    case 'name':
      return (
        <span
          data-ent={layer.entryId}
          data-k={layer.entryKind}
          className="rounded-sm"
          // A type nobody defines draws muted text, which fails on a second fill or a lit row.
          style={kindMarkStyle('entity', layer.colour, { tint: paints, plainText: plainText || (layer.colour.hue === 'faint' && faintPlain) })}
        >
          {node}
        </span>
      );
    case 'mark':
      return (
        <span
          data-a={layer.id}
          data-st={layer.style}
          title={layer.name}
          className={activeMarkId === layer.id ? 'rounded-sm ring-2 ring-[var(--focus)]' : undefined}
          // A highlight with no room for its tint is drawn as an underline, so the mark does not vanish.
          style={
            layer.style === 'highlight' && !paints
              ? { ...markStyle(layer.colour, 'underline'), textUnderlineOffset: fallbackOffset(linesTaken) }
              : markStyle(layer.colour, layer.style)
          }
        >
          {node}
        </span>
      );
    case 'find':
      return (
        // The current match takes the mock's .a-find-cur look, a warn fill and outline, so it stands apart from the other matches' search hue.
        <mark
          className={`rounded-sm ${layer.current ? 'a-find-cur outline-2 outline-[var(--warn)]' : ''}`}
          style={layer.current ? { ...kindMarkStyle('search'), background: 'var(--warn-soft)' } : kindMarkStyle('search')}
          data-kind="search"
        >
          {node}
        </mark>
      );
  }
}

/**
 * One paragraph: its own text, split at every layer boundary, with the layers wrapped around the pieces (outermost first), a
 * speaker chip at the start of each quoted phrase and the bookmark gutter at its left. Memoised on its props, so scrolling
 * (which changes none of them) draws no paragraph again.
 */
export const Para = memo(function Para({
  paragraph,
  layers,
  find = NO_FIND,
  findCurrent = -1,
  activeMarkId,
  flash = false,
  renderGutter,
  onPickSpeaker,
}: ParaProps) {
  const found: Layer[] = find.map((range, i) => ({ kind: 'find', start: range.start, end: range.end, current: i === findCurrent }));
  const pieces = composeLayers(paragraph.text, found.length ? [...layers, ...found] : layers);
  return (
    <div
      data-para={paragraph.id}
      data-ch={paragraph.chapterId}
      data-just-changed={flash ? '' : undefined}
      className={`relative py-1.5 focus-visible:outline-2 focus-visible:outline-[var(--focus)] ${flash ? `flash ${CHANGE_HIGHLIGHT_CLASSES}` : ''}`}
    >
      {/* Centred in the text's 24 px inset: a ribbon's glyph keeps 6 px from the panel edge and from the first letter (XSC-21). */}
      <div data-gutter="" className="absolute inset-y-0 left-[-20px] w-4">
        {renderGutter?.(paragraph)}
      </div>
      <p data-pid={paragraph.id} className="m-0 whitespace-pre-wrap">
        {pieces.map((piece) => {
          let node: ReactNode = piece.text;
          const { paints, plainText, shared } = planTints(piece.layers.map(tintRank), flash);
          // The underline marks on these words hold one offset; each highlight drawn as a line takes the next.
          let linesTaken = piece.layers.some(isUnderline) ? 1 : 0;
          for (let i = piece.layers.length - 1; i >= 0; i--) {
            const layer = piece.layers[i];
            node = wrap(layer, node, activeMarkId, { paints: paints[i], plainText, faintPlain: flash || shared, linesTaken });
            if (layer.kind === 'mark' && layer.style === 'highlight' && !paints[i]) linesTaken++;
          }
          return (
            <Fragment key={piece.start}>
              {piece.chipFor ? <Chip phrase={piece.chipFor} onPick={onPickSpeaker} /> : null}
              {node}
            </Fragment>
          );
        })}
      </p>
    </div>
  );
});
