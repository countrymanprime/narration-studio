import { useErrorToast } from '../../../hooks/useErrorToast';
import type { RetryLevel, RetryMode, RetryModeAnswer } from '../../../api/contracts/editStacks';
import { Button } from '../../primitives/Button';
import { StatusBadge } from '../../primitives/StatusBadge';
import { SectionLabel } from '../../primitives/SectionLabel';
import { ToggleGroup } from '../../primitives/ToggleGroup';
import { TooltipTarget } from '../../primitives/Tooltip';
import { RETRY_LABEL, RETRY_SHORT, STACK_TEXT } from './stackText';
import { useRetryMode } from './useRetryMode';
import { plural } from '../../../plural';

export interface RetryBarProps {
  level: RetryLevel;
  chapterId: string;
  /** The passage, for the passage level; '' otherwise. */
  passageId?: string;
  /** How many retries could be stacked at this level. The count shows only while the mode is stack. */
  count: number;
  /** Why the stack action is off (the DAW cannot, or a take is kept), or undefined when it is on. */
  reason?: string;
  /** Asks to stack. The question comes first; this moves nothing. */
  onStack: () => void;
  /** Called with the host's answer after the choice is stored, so the page counts again. */
  onChange?: (answer: RetryModeAnswer) => void;
  /** The level's name for the group, "chapter" in "How retries are kept in this chapter". */
  scope?: string;
}

const MODES: readonly RetryMode[] = ['stack', 'leave'];

/**
 * How a project, a chapter or a passage keeps its retries (the mock's `RetryBar`): stacked on the first read's spot, or left where they were
 * recorded. Choosing stores the choice through the port and moves no audio. Under stack it shows how many retries can be stacked and the one
 * action that stacks them, behind a question; under leave there is neither. A passage can also follow its chapter.
 */
export function RetryBar({ level, chapterId, passageId = '', count, reason, onStack, onChange, scope = level }: RetryBarProps) {
  const { answer, choose, error, retry } = useRetryMode(level, chapterId, passageId, onChange);
  useErrorToast(error, retry);
  const mode = answer?.mode;
  const follows = level === 'passage' && answer !== null && answer.set === undefined;
  const options = [
    ...(level === 'passage'
      ? [{ value: 'inherit', label: follows && answer ? `Chapter · ${RETRY_SHORT[answer.mode]}` : 'Chapter', title: 'Follow the chapter' }]
      : []),
    ...MODES.map((m) => ({ value: m, label: RETRY_SHORT[m], title: RETRY_LABEL[m] })),
  ];
  const value = follows ? 'inherit' : (answer?.set ?? mode ?? '');
  return (
    <div className="flex flex-wrap items-center gap-2" data-retry-bar={level}>
      <SectionLabel>{STACK_TEXT.howKept}</SectionLabel>
      {/* The toggle and the stack action end the row, where a drawer's other actions end (alignment rule A4). */}
      <span className="flex-1" />
      <ToggleGroup
        label={`How retries are kept in this ${scope}`}
        look="segmented"
        value={value}
        // While the mode loads, or cannot be read, every option is off and says so (the option's own title says what it means, not why it is off).
        options={
          answer
            ? options
            : options.map((o) => ({
                ...o,
                disabled: true,
                disabledReason: retry ? 'How retries are kept could not be read.' : 'Loading how retries are kept…',
              }))
        }
        onChange={(v) => void choose(v === 'inherit' ? '' : (v as RetryMode))}
      />
      {mode === 'stack' && count > 0 ? (
        <span title="Later reads that can go on the first read’s spot" data-stack-count>
          <StatusBadge tone="info" label={`${plural(count, 'retry', 'retries')} can be stacked`} />
        </span>
      ) : null}
      {mode === 'stack' ? (
        reason !== undefined || count === 0 ? (
          <TooltipTarget text={reason ?? 'There are no retries to stack.'}>
            <Button variant="secondary" size="sm" disabled data-stack-all>
              {STACK_TEXT.action}
            </Button>
          </TooltipTarget>
        ) : (
          <Button variant="secondary" size="sm" data-stack-all onClick={onStack}>
            {STACK_TEXT.action}
          </Button>
        )
      ) : null}
    </div>
  );
}
