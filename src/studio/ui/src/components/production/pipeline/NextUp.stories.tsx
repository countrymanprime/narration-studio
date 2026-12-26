import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { Panel } from '../../primitives/Panel';
import { NextUp } from './NextUp';
import { WPH } from '../../schedule/estimates';
import { NEXT_UP_BUSY, NEXT_UP_EMPTY } from './pipelineFixtures';

/** What is drawn: the text without the hidden spoken copies of the figures. */
const drawn = (el: Element): string => {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove());
  return copy.textContent ?? '';
};

const meta = {
  title: 'Production/NextUp',
  component: NextUp,
  args: { inputs: NEXT_UP_BUSY, onGo: fn(), timer: { running: false, onStart: fn() } },
  render: (args) => (
    <div className="max-w-[26rem]">
      <Panel title="Next up">
        <NextUp {...args} />
      </Panel>
    </div>
  ),
} satisfies Meta<typeof NextUp>;

export default meta;
type Story = StoryObj<typeof meta>;

// Ranked by work-hours at risk; each item has a title, a sub line and one action, and the recording item also starts the stage timer.
export const Ranked: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    // "about" stays before an ordinary figure (it is dropped only before "<0h 01m").
    await expect(drawn(canvas.getByText(/% recorded · about /))).toMatch(/50% recorded · about 0h 30m of finished audio left/);
    canvas.getByRole('button', { name: 'Start timer on Chapter 4' }).click();
    await expect(args.timer.onStart).toHaveBeenCalledWith('c4', 'recording');
  },
};

export const Empty: Story = { args: { inputs: NEXT_UP_EMPTY } };
export const TimerRunning: Story = { args: { timer: { running: true, onStart: fn() } } };

// #3443: a chapter recorded to 99.5% reads 99% (as its Record cell does, never 100 before it is whole) and the few seconds left read "<0h 01m", never "0h 01m".
export const AlmostRecorded: Story = {
  args: { inputs: { ...NEXT_UP_BUSY, recording: { chapterId: 'c4', stage: 'recording', name: 'Chapter 4', words: WPH, share: 0.9999, percent: 99 } } },
  play: async ({ canvasElement }) => {
    const sub = within(canvasElement).getByText(/% recorded · /);
    await expect(drawn(sub)).toMatch(/^99% recorded · <0h 01m of finished audio left/);
    await expect(drawn(sub)).not.toMatch(/about <0h/);
  },
};

// #4304: the Pickup session row spells out up to three chapters ("Chapter 2, Chapter 3 and Chapter 5") and past that says a count.
const CHAPTERS = Array.from({ length: 40 }, (_, i) => `Chapter ${i + 1}`);
const pickupInputs = (count: number, lines: number) => ({
  ...NEXT_UP_EMPTY,
  pickups: {
    lines,
    chapters: CHAPTERS.slice(0, count),
    titles: CHAPTERS.slice(0, count).map((name) => `${name}: A chapter title that is long enough to wrap in a narrow card`),
  },
});

export const PickupChaptersNamed: Story = {
  args: { inputs: pickupInputs(3, 1) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Pickup session · 1 line')).toBeTruthy();
    await expect(canvas.getByText('Chapter 1, Chapter 2 and Chapter 3')).toBeTruthy();
  },
};

// Past the cap the row says a count that is a button: it opens the full headings, one to a line, in a list that scrolls inside the card.
export const PickupChaptersMany: Story = {
  args: { inputs: pickupInputs(40, 57) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: '40 chapters' });
    await expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    await expect(await within(canvasElement.ownerDocument.body).findByRole('list', { name: 'Chapters with open pickups' })).toBeTruthy();
  },
};

// Three names that do not read in one line are a count too: the cap is length as well as number.
export const PickupChaptersLong: Story = {
  args: {
    inputs: {
      ...NEXT_UP_EMPTY,
      pickups: { lines: 3, chapters: ['The Extraordinarily Long Chapter Title', 'Another Very Long Chapter Heading Here', 'A Third Long Heading'] },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button', { name: '3 chapters' })).toBeTruthy();
  },
};
