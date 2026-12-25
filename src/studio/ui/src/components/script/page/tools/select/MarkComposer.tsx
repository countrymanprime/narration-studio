import { useState } from 'react';
import { confirmDiscard } from '../../../../../studio/drafts/confirmDiscard';
import { useShowInRail } from '../../data/useShowInRail';
import { useMarks, useScriptCommands } from '../../data/useScriptData';
import { Button } from '../../../../primitives/Button';
import { Dialog } from '../../../../primitives/Dialog';
import { FIELD_LABEL_CLASSES, Field } from '../../../../primitives/Field';
import { Select } from '../../../../primitives/Select';
import type { ReaderSelection } from '../../registry/contextProvider';
import { savesOnCtrlEnter } from '../../../../../input/savesOnCtrlEnter';

const TITLE_SHOWN = 60;
export const QUERY_NEEDED = 'Write the question first.';

/** The dialog's title: Mark and the selected words, quoted and shortened with an ellipsis past 60 characters (the mock's "Mark" eyebrow over the words). */
export const composerTitle = (quote: string): string => `Mark “${quote.length > TITLE_SHOWN ? `${quote.slice(0, TITLE_SHOWN)}…` : quote}”`;

/**
 * One composer for every kind of mark (the mock's `Composer`): pick a type, add a note if you want one. A type that asks needs
 * its question, and its mark starts open. The page mounts it while a mark is being made and unmounts it on `onClose`; focus
 * goes back to what opened it.
 */
export function MarkComposer({
  type,
  selection,
  onClose,
  returnFocus,
}: {
  type: string;
  selection: ReaderSelection;
  onClose: () => void;
  /** Where focus goes when the button that opened this has gone with the selection toolbar. */
  returnFocus?: () => HTMLElement | null;
}) {
  const { types } = useMarks();
  const commands = useScriptCommands();
  const showInRail = useShowInRail();
  const [chosen, setChosen] = useState(type);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const kind = types.find((row) => row.key === chosen) ?? types[0];
  const asks = kind?.asks ?? false;

  const save = async () => {
    if (asks && !text.trim()) {
      setProblem(QUERY_NEEDED);
      return;
    }
    setSaving(true);
    const mark = await commands.addMark(selection, chosen, text);
    setSaving(false);
    if (!mark) return;
    onClose();
    showInRail({ tab: 'marks', sel: mark.id });
  };

  // Escape and the close button are ways out, not a decision to throw the note away: with text typed they ask. The Discard note button's own label is the decision (#3400).
  const leave = async () => {
    if (text.trim() !== '') {
      const discard = await confirmDiscard('your note');
      if (!discard) return;
    }
    onClose();
  };

  return (
    <Dialog
      dismissOnOutsidePress={false}
      title={composerTitle(selection.quote)}
      onClose={() => void leave()}
      actionsAlign="end"
      returnFocus={returnFocus}
      actions={
        <>
          {/* A button that drops typed text says so; with nothing typed it only closes (#3400). */}
          <Button variant="secondary" onClick={onClose}>
            {text.trim() !== '' ? 'Discard note' : 'Close'}
          </Button>
          <Button pending={saving} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3" onKeyDown={(event) => savesOnCtrlEnter(event, () => !saving && void save())}>
        <div>
          <label className={FIELD_LABEL_CLASSES} htmlFor="mark-type">
            Type
          </label>
          <div className="mt-2">
            <Select
              id="mark-type"
              fullWidth
              value={kind?.key ?? chosen}
              onChange={(next) => {
                setChosen(next);
                setProblem('');
              }}
              options={types.map((row) => ({ value: row.key, label: row.name + (row.asks ? ' (tracks a reply)' : '') }))}
            />
          </div>
        </div>
        <Field
          key={asks ? 'question' : 'note'}
          label={asks ? 'Your question' : 'Note (optional)'}
          textarea
          autoFocus
          value={text}
          onChange={(next) => {
            setText(next);
            setProblem('');
          }}
          placeholder={asks ? 'What do you need to ask the author?' : 'Anything you want to remember here'}
          error={problem}
        />
      </div>
    </Dialog>
  );
}
