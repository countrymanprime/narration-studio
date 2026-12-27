import { useEffect } from 'react';
import { TOAST_ERROR_MAX_CHARS, useOwnToasts } from '../../../hooks/useErrorToast';
import { overlay } from '../../../overlay/overlayService';
import { shortened } from '../../../visibleText';
import { Button } from '../../primitives/Button';
import { TooltipTarget } from '../../primitives/Tooltip';
import { IconButton } from '../../primitives/IconButton';
import { Select } from '../../primitives/Select';
import { useTakeCompare, type TakeCompareArgs } from './useTakeCompare';

/**
 * Hear a line's takes one after another: Play every take in order, or two takes the narrator picks, A then B. The pickers start on the kept take
 * and the suggested one. Takes at different levels are not comparable, so the pickers say how far apart the two are. Nothing here keeps a take.
 */
export function TakeCompare(props: TakeCompareArgs) {
  const { passage } = props;
  const c = useTakeCompare(props);
  const options = passage.takes.map((t) => ({ value: t.id, label: t.label }));
  // Why A then B is off, else how far apart the two picked takes are: on the button, so nothing under the row moves when a pick changes.
  const abWhy = c.running === 'ab' ? null : c.abReason;
  const apart = c.levelGap === null ? '' : `These two were recorded ${c.levelGap.toFixed(1)} dB apart, so they are not comparable by loudness or noise.`;
  // The takes a run leaves out, said once each time it starts; the message goes with the takes.
  const own = useOwnToasts();
  useEffect(() => {
    if (c.skipped.length) overlay.toast(shortened(c.skipped.join(' '), TOAST_ERROR_MAX_CHARS), { topic: own.topic });
  }, [c.skipped, own]);
  return (
    <div
      role="group"
      aria-label="Compare takes"
      data-compare
      className="flex flex-col gap-1.5"
      onKeyDown={(event) => {
        // Escape stops a run in progress; with none it is left to the page (close the card, clear the selection, close the drawer).
        if (event.key !== 'Escape' || !c.running) return;
        event.stopPropagation();
        c.stop();
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* While every take plays, the button that started the run stops it: one Stop, where the press was (#4148). */}
        {c.running === 'every' ? (
          <IconButton action="stop" label="Stop comparing" data-tall data-tstop onClick={c.stop} />
        ) : (
          <IconButton action="play" label="Play every take" data-tall {...(c.everyReason ? { disabledReason: c.everyReason } : {})} onClick={c.playEvery} />
        )}
        {passage.takes.length > 1 ? (
          <>
            <Select label="First take to compare" value={c.aId} options={options} onChange={c.setA} />
            <Select label="Second take to compare" value={c.bId} options={options} onChange={c.setB} />
            {/* While A then B plays, the same button stops it, as Play every take does. */}
            <TooltipTarget text={abWhy ?? apart}>
              <Button
                variant="secondary"
                data-abplay
                data-tstop={c.running === 'ab' ? true : undefined}
                aria-disabled={abWhy ? true : undefined}
                aria-description={(abWhy ?? apart) || undefined}
                onClick={() => (c.running === 'ab' ? c.stop() : c.abReason ? undefined : c.playAB())}
              >
                {c.running === 'ab' ? 'Stop comparing' : 'A then B'}
              </Button>
            </TooltipTarget>
          </>
        ) : null}
      </div>
    </div>
  );
}
