// @vitest-environment jsdom
// The focus an Undo asks for is given only if the narrator has not moved on, and never out of a text box (#4620).
import { fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { askUndoFocus, giveUndoFocus } from './undoFocus';

const PAGE = '<input id="box"><button id="other"></button><div id="list"></div>';
const ROW = '<div data-sug="a"><button data-sug-edit></button></div>';

describe('the keyboard after Undo of a suggestion', () => {
  beforeEach(() => {
    document.body.innerHTML = PAGE;
  });
  const list = () => document.querySelector<HTMLElement>('#list')!;
  const edit = () => document.querySelector<HTMLElement>('[data-sug-edit]');
  const back = () => {
    list().innerHTML = ROW;
    giveUndoFocus(list());
  };

  it('goes to the Edit of the suggestion when it is back, and not before', () => {
    askUndoFocus('a');
    giveUndoFocus(list());
    back();
    expect(document.activeElement).toBe(edit());
  });

  it('stays in a box the narrator has gone to and typed in', () => {
    askUndoFocus('a');
    const box = document.querySelector<HTMLInputElement>('#box')!;
    box.focus();
    fireEvent.keyDown(box, { key: 'x' });
    back();
    expect(document.activeElement).toBe(box);
  });

  it('stays where the narrator pressed, and ignores the second Enter of the press', () => {
    askUndoFocus('a');
    const other = document.querySelector<HTMLElement>('#other')!;
    fireEvent.keyDown(document.body, { key: 'Enter' });
    back();
    expect(document.activeElement).toBe(edit());
    askUndoFocus('a');
    list().innerHTML = '';
    other.focus();
    fireEvent.mouseDown(other);
    back();
    expect(document.activeElement).toBe(other);
  });
});
