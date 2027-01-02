import type { StackPassage } from '../model/stacking';

/** A line of the script with the reads the stack works on: the model's passage plus what the dialog names it by. */
export interface StackLine extends StackPassage {
  /** The takes, each with what the takes list calls it. */
  takes: readonly (StackPassage['takes'][number] & { label?: string })[];
  /** The script's words for the line, as the dialog shows it. */
  script: string;
}
