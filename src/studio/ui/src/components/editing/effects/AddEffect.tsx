import { useEffect, useRef } from 'react';
import { useErrorToast } from '../../../hooks/useErrorToast';
import type { FxList } from '../../../ports/daw';
import { UnreadLine } from '../../layout/UnreadLine';
import { Button } from '../../primitives/Button';
import { SectionLabel } from '../../primitives/SectionLabel';
import { fmtPct, type Impact } from './effectsMath';
import type { FxFavourites } from './useFxFavourites';
import type { ChooseState } from '../range/fx/useChooseInDaw';
import { ChooseInDaw } from './ChooseInDaw';
import { focusIsLost } from '../../../hooks/focusIsLost';
import { focusDrawerTab } from '../drawer/focusDrawerTab';

/** Choose in the DAW as Add an effect offers it: the button's DAW, why it is off for these words ('' when on), where it is, and its steps. */
export interface AddEffectChoose {
  dawName: string;
  reason: string;
  state: ChooseState;
  onChoose: () => void;
  onKeep: () => void;
  onCancel: () => void;
  onCheck: () => void;
}

export const SELECT_FIRST = 'Select the words first.';

/**
 * Add an effect to the selected words. With no selection the button is off and says so in its hint; a DAW that cannot add one gives its own
 * reason there. Over the cap, the question `onAdd` opens says so. The DAW's own chains are listed under their source.
 * With a DAW that has an FX window of its own, Choose in the DAW opens it for the words so any plug-in the DAW has can go on them (#2251).
 */
export function AddEffect({
  hasSelection,
  reason,
  impact,
  list,
  favourites,
  onAdd,
  choose,
}: {
  hasSelection: boolean;
  /** Why the DAW cannot add one to this selection, or ''. */
  reason: string;
  /** What the selection does to the coverage; null with no usable selection. */
  impact: Impact | null;
  list: FxList | null;
  /** The narrator's favourites, when the page has them: each listed chain gets a star and the list is already in favourites-first order. */
  favourites?: FxFavourites;
  onAdd: () => void;
  /** Choose in the DAW (#2251), for a DAW with an FX window of its own; absent for any other. */
  choose?: AddEffectChoose;
}) {
  // Choose switches off as the DAW's window opens, and its panel goes with Keep it or Cancel: focus follows to the panel and back (#4513).
  const section = useRef<HTMLElement>(null);
  const chose = useRef(false);
  const phase = choose?.state.phase ?? 'idle';
  useEffect(() => {
    if (!chose.current || phase === 'opening') return;
    const lost = focusIsLost() || document.activeElement?.matches('[data-choose-open]');
    if (phase === 'choosing') {
      if (lost) section.current?.querySelector<HTMLElement>('[data-choose-in-daw]')?.focus();
      return;
    }
    chose.current = false;
    if (!lost) return;
    const opener = section.current?.querySelector<HTMLButtonElement>('[data-choose-open]');
    if (opener && !opener.disabled) opener.focus();
    else focusDrawerTab();
  }, [phase]);
  const note = !hasSelection ? SELECT_FIRST : reason;
  const chooseWhy = !hasSelection ? SELECT_FIRST : (choose?.reason ?? '');
  // A favourite list that was never read would be saved over with the one name starred, so the stars wait for it.
  const sayUnread = useErrorToast(favourites?.error, favourites?.retry && (() => void favourites.retry?.()));
  const rereadFavourites = favourites?.retry;
  return (
    <section ref={section} aria-label="Add an effect" className="flex flex-col gap-2">
      <SectionLabel>Add an effect</SectionLabel>
      {impact && !note ? (
        <p className="m-0 text-[length:var(--font-size-sm)]" data-impact>
          Coverage {fmtPct(impact.before)} → <b>{fmtPct(impact.after)}</b>
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <Button disabledReason={note} onClick={onAdd}>
          Add effect
        </Button>
        {choose ? (
          <Button
            variant="secondary"
            data-choose-open
            pending={choose.state.phase === 'opening'}
            disabled={!chooseWhy && choose.state.phase !== 'idle'}
            disabledReason={chooseWhy}
            onClick={() => {
              chose.current = true;
              choose.onChoose();
            }}
          >
            {choose.state.phase === 'opening' ? `Opening ${choose.dawName}…` : `Choose in ${choose.dawName}…`}
          </Button>
        ) : null}
      </div>
      {choose?.state.phase === 'choosing' ? (
        <ChooseInDaw state={choose.state} dawName={choose.dawName} onKeep={choose.onKeep} onCancel={choose.onCancel} onCheck={choose.onCheck} />
      ) : null}
      {list ? (
        <div className="flex flex-col gap-2" aria-label={list.source} role="group">
          {/* A section label like Add an effect's, not a muted line that read as the note above's second line (alignment audit R3ED-18). */}
          <SectionLabel>{list.source}</SectionLabel>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[length:var(--font-size-sm)]">
            {list.choices.map((c) => {
              const starred = favourites?.names.some((n) => n.toLowerCase() === c.name.toLowerCase()) ?? false;
              return (
                // The chain's name, then its action at the right, 8 px from the next row (XED-16).
                <li key={c.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{c.name}</span>
                  {favourites ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={`Favourite ${c.name}`}
                      aria-pressed={starred}
                      disabledReason={rereadFavourites ? 'The favourites could not be read.' : ''}
                      onClick={() => favourites.toggle(c.name)}
                    >
                      {starred ? '★ Favourite' : 'Favourite'}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {/* Its message goes after a while: the way to read them again stays here until they are read. */}
          {rereadFavourites ? (
            <UnreadLine failed reading="Reading the favourites…" unread="The favourites could not be read." retry={() => rereadFavourites().then(sayUnread)} />
          ) : favourites ? (
            <p data-fav-line className="m-0 flex min-h-8 items-center text-[length:var(--font-size-sm)] text-[var(--text-muted)]">
              Favourites apply to every project.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
