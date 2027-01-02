// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button } from './Button';
import { forgetEchoClicks } from './echoGuard';

/** A row whose button is replaced by another on a press, and a second row that only draws a new button then. */
function Rows({ swaps = true }: { swaps?: boolean }) {
  const [going, setGoing] = useState(false);
  return (
    <>
      <input aria-label="Note" />
      <div>
        {going && !swaps ? null : going ? (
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

/** A replacement that comes later than the pressed button goes, as after a host's answer. */
function Late({ shown, gone = false }: { shown: boolean; gone?: boolean }) {
  return (
    <>
      <input aria-label="Note" />
      <div>
        {!gone && <Button key="download">Download</Button>}
        {shown && (
          <Button key="cancel" replacesPressed>
            Cancel
          </Button>
        )}
      </div>
    </>
  );
}

describe('a button that takes the place of the one pressed (#3318)', () => {
  afterEach(() => {
    cleanup();
    forgetEchoClicks();
  });

  const press = (detail: number, swaps = true) => {
    render(<Rows swaps={swaps} />);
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

  it('gives nothing to a button that only appears elsewhere', () => {
    press(0, false);
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves the keyboard where the narrator has put it before the new button appears', () => {
    const { rerender } = render(<Late shown={false} />);
    const download = screen.getByRole('button', { name: 'Download' });
    fireEvent.click(download, { detail: 0 });
    rerender(<Late shown={false} gone />);
    screen.getByRole('textbox', { name: 'Note' }).focus();
    rerender(<Late shown gone />);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Note' }));
  });
});
