// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button } from './Button';
import { forgetEchoClicks } from './echoGuard';

/** A row whose button is replaced by another on a press, and a second row that only draws a new button then. */
function Rows() {
  const [going, setGoing] = useState(false);
  return (
    <>
      <div>
        {going ? (
          <Button key="cancel" replacesPressed>
            Cancel
          </Button>
        ) : (
          <Button key="download" onClick={() => setGoing(true)}>
            Download
          </Button>
        )}
      </div>
      <div>{going && <Button replacesPressed>Elsewhere</Button>}</div>
    </>
  );
}

describe('a button that takes the place of the one pressed (#3318)', () => {
  afterEach(() => {
    cleanup();
    forgetEchoClicks();
  });

  const press = (detail: number) => {
    render(<Rows />);
    const download = screen.getByRole('button', { name: 'Download' });
    download.focus();
    fireEvent.click(download, { detail });
  };

  it('takes the keyboard after a key, and only in the place the pressed one was', () => {
    press(0);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('leaves focus alone after a pointer', () => {
    press(1);
    expect(document.activeElement).toBe(document.body);
  });
});
