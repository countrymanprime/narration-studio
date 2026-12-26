// @vitest-environment jsdom
import { fireEvent, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Radio, RadioGroup } from './RadioGroup';

afterEach(cleanup);

const OPTIONS = [
  { value: 'reference', label: 'Not a chapter', description: 'A part title, an epigraph or a false split. Hidden from navigation too.' },
  { value: 'opening', label: 'Keep for later', description: 'Stays in the manuscript, not recorded.' },
] as const;

function Controlled({ onChange = () => undefined }: { onChange?: (next: 'reference' | 'opening') => void }) {
  const [value, setValue] = useState<'reference' | 'opening'>('reference');
  return (
    <RadioGroup
      label="What is it?"
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
      options={OPTIONS}
    />
  );
}

describe('RadioGroup', () => {
  it('names the group and each option, with the description visible for both at once', () => {
    render(<Controlled />);
    expect(screen.getByRole('radiogroup', { name: 'What is it?' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Not a chapter' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Keep for later' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/A part title, an epigraph/)).toBeTruthy();
    expect(screen.getByText(/Stays in the manuscript/)).toBeTruthy();
  });

  it('switches on a click and reports the new value', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Controlled onChange={onChange} />);
    await user.click(screen.getByRole('radio', { name: 'Keep for later' }));
    expect(onChange).toHaveBeenCalledWith('opening');
    expect(screen.getByRole('radio', { name: 'Keep for later' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Not a chapter' }).getAttribute('aria-checked')).toBe('false');
  });

  it('switches on the label text being pressed', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.click(screen.getByText('Keep for later'));
    expect(screen.getByRole('radio', { name: 'Keep for later' }).getAttribute('aria-checked')).toBe('true');
  });

  it('moves with the arrow keys', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.tab();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Keep for later' }).getAttribute('aria-checked')).toBe('true');
  });

  // The rim is the token paletteContrast.test.ts holds at 3:1, so a choice not taken does not look switched off (#4390).
  it('draws an unselected option with a --surface fill and a --line-strong rim', () => {
    render(<Controlled />);
    const classes = screen.getByRole('radio', { name: 'Keep for later' }).className.split(' ');
    expect(classes).toContain('bg-[var(--surface)]');
    expect(classes).toContain('border-[var(--line-strong)]');
  });

  it('arrow keys skip a disabled radio', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    function Three() {
      const [value, setValue] = useState<'a' | 'b' | 'c'>('a');
      return (
        <RadioGroup
          label="Theme"
          value={value}
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
          options={[
            { value: 'a', label: 'Alpha' },
            { value: 'b', label: 'Beta', disabled: true },
            { value: 'c', label: 'Gamma' },
          ]}
        />
      );
    }
    render(<Three />);
    await user.tab();
    expect(screen.getByRole('radio', { name: 'Alpha' })).toBe(document.activeElement);
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Gamma' }).getAttribute('aria-checked')).toBe('true');
    await user.keyboard('{ArrowUp}');
    expect(onChange.mock.calls.map((call) => call[0])).toEqual(['c', 'a']);
  });

  it('clicking the label of a disabled radio leaves it off', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <RadioGroup
        label="Theme"
        value="a"
        onChange={onChange}
        options={[
          { value: 'a', label: 'Alpha' },
          { value: 'b', label: 'Beta', disabled: true },
        ]}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Beta' }).getAttribute('aria-disabled')).toBe('true');
    await user.click(screen.getByText('Beta'));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: 'Beta' }).getAttribute('aria-checked')).toBe('false');
  });

  it("each option's description is its aria-describedby", () => {
    render(<Controlled />);
    for (const option of OPTIONS) {
      const radio = screen.getByRole('radio', { name: option.label });
      const id = radio.getAttribute('aria-describedby');
      expect(id).toBeTruthy();
      const description = document.getElementById(id as string);
      expect(description?.textContent).toBe(option.description);
      expect(screen.getByText(option.description)).toBe(description);
    }
  });

  it('leaves aria-describedby off an option without a description', () => {
    render(<RadioGroup label="Theme" value="a" onChange={() => undefined} options={[{ value: 'a', label: 'Alpha' }]} />);
    expect(screen.getByRole('radio', { name: 'Alpha' }).hasAttribute('aria-describedby')).toBe(false);
  });

  it('a standalone Radio works controlled by checked', async () => {
    const onCheckedChange = vi.fn();
    const user = userEvent.setup();
    function Solo() {
      const [checked, setChecked] = useState(false);
      return (
        <Radio
          name="solo"
          value="v"
          label="Solo"
          description="Picked on its own."
          checked={checked}
          onCheckedChange={() => {
            onCheckedChange();
            setChecked(true);
          }}
        />
      );
    }
    render(<Solo />);
    const radio = screen.getByRole('radio', { name: 'Solo' });
    expect(radio.getAttribute('aria-checked')).toBe('false');
    expect(document.getElementById(radio.getAttribute('aria-describedby') as string)?.textContent).toBe('Picked on its own.');
    await user.click(radio);
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
    expect(radio.getAttribute('aria-checked')).toBe('true');
  });

  it('a disabled option with a reason carries it as a tooltip and as its accessible description, and draws no text of its own', () => {
    render(
      <RadioGroup
        label="Where"
        value="a"
        onChange={() => undefined}
        options={[
          { value: 'a', label: 'Here' },
          { value: 'b', label: 'There', disabled: true, reason: 'There is not available yet.' },
        ]}
      />,
    );
    const there = screen.getByRole('radio', { name: 'There' });
    expect(there.getAttribute('aria-disabled')).toBe('true');
    const described = document.getElementById(there.getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toBe('There is not available yet.');
    expect(described?.className).toContain('sr-only');
    expect(screen.queryByText('There is not available yet.', { selector: ':not(.sr-only)' })).toBeNull();
  });

  it('a disabled option with a reason and a description is described by both, and the description keeps its start edge when the page is right to left', () => {
    render(
      <RadioGroup
        label="Where"
        value="a"
        onChange={() => undefined}
        options={[
          { value: 'a', label: 'Here' },
          { value: 'b', label: 'There', description: 'Over there.', disabled: true, reason: 'There is not available yet.' },
        ]}
      />,
    );
    const there = screen.getByRole('radio', { name: 'There' });
    const ids = (there.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual(['There is not available yet.', 'Over there.']);
    // A logical margin, so the description stays under the label right to left; the reason is still a tooltip with no text of its own in the page.
    const description = screen.getByText('Over there.');
    expect(description.className).toMatch(/\bms-\[/);
    expect(description.className).not.toMatch(/\bml-\[/);
    expect(screen.queryByText('There is not available yet.', { selector: ':not(.sr-only)' })).toBeNull();
  });

  // The 16 px circle takes a press 24 px each way (`HIT_AREA`), inside the 10 px between two options (#3681).
  it('draws every radio with the 24 px hit area', () => {
    render(<RadioGroup label="What is it?" value="reference" onChange={() => undefined} options={OPTIONS} />);
    for (const radio of screen.getAllByRole('radio')) expect(radio.className).toContain('after:min-h-6');
  });
});

describe('RadioGroup, a reason that arrives', () => {
  it('keeps the label that was on screen, so a press on it is not lost from the page', () => {
    const group = (reason?: string) => (
      <RadioGroup
        label="Mode"
        value="a"
        onChange={() => undefined}
        options={[{ value: 'a', label: 'Alpha', disabled: Boolean(reason), reason: reason ?? '' }]}
      />
    );
    const { rerender } = render(group());
    const label = screen.getByText('Alpha');
    rerender(group('After this take.'));
    expect(screen.getByText('Alpha')).toBe(label);
    rerender(group());
    expect(screen.getByText('Alpha')).toBe(label);
  });
});

// #4197: a radio presses on Space's keyup, held keys or not.
describe('RadioGroup and a chord', () => {
  it.each(['ctrlKey', 'altKey', 'metaKey'])('keeps the choice when Space is pressed with %s', (held) => {
    const onChange = vi.fn();
    render(<RadioGroup label="What is it?" value="reference" onChange={onChange} options={OPTIONS} />);
    const other = screen.getAllByRole('radio')[1]!;
    other.focus();
    onChange.mockClear();
    fireEvent.keyDown(other, { key: ' ', [held]: true });
    fireEvent.keyUp(other, { key: ' ', [held]: true });
    expect(onChange).not.toHaveBeenCalled();
  });
});

// The modifier may come up before Space does.
describe('RadioGroup and a chord let go early', () => {
  it('keeps the choice when Ctrl is up before Space', () => {
    const onChange = vi.fn();
    render(<RadioGroup label="What is it?" value="reference" onChange={onChange} options={OPTIONS} />);
    const other = screen.getAllByRole('radio')[1]!;
    other.focus();
    onChange.mockClear();
    fireEvent.keyDown(other, { key: ' ', ctrlKey: true });
    fireEvent.keyUp(other, { key: ' ' });
    expect(onChange).not.toHaveBeenCalled();
    // The next plain Space is a press.
    fireEvent.keyDown(other, { key: ' ' });
    fireEvent.keyUp(other, { key: ' ' });
    expect(onChange).toHaveBeenCalled();
  });
});
