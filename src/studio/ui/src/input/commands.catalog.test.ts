import { describe, expect, it } from 'vitest';
import { COMMAND_CATALOG, findCommand } from './commands.catalog';
import { findConflicts } from './findConflicts';
import { defaultKeymap } from './keymap';
import { scopesOverlap } from './scopes';
import { commandsFor } from './surfaces';

describe('COMMAND_CATALOG', () => {
  it('has no duplicate id', () => {
    const ids = COMMAND_CATALOG.map((command) => command.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // The shortcut sheet and the Keyboard panel list rows by scope, in catalogue order: a row of another group between two rows of one group splits that
  // group's run under the scope's heading (#3349: the project picker's Back landed inside Proof's). Labels also have to fit a 360 px sheet on one line.
  it.each(['help', 'settings'] as const)('on the %s surface the rows of one group stay together under their scope heading, with a short label', (surface) => {
    const rows = commandsFor(surface);
    for (const scope of new Set(rows.map((row) => row.scope))) {
      const groups = rows.filter((row) => row.scope === scope).map((row) => row.group ?? '');
      const runs = groups.filter((group, index) => index === 0 || group !== groups[index - 1]);
      expect(runs, `${surface}/${scope}: a group appears in two runs: ${runs.join(' | ')}`).toEqual([...new Set(runs)]);
    }
    // The project picker's Back wrapped at 360 px with its key cap on a line of its own.
    expect(findCommand('project.back')!.label.length).toBeLessThanOrEqual(32);
  });

  it('has a non-empty label and at least one default gesture for every command but those listed as having none', () => {
    // Rare enough that a key of its own is too much (the designer's ruling on #4844): in the jump menu and in Settings for a narrator who wants one.
    // `keys.toggle` is held with Alt, which is no gesture; a key or a pedal of its own is the narrator's to give (#5144).
    const keyless = new Set(['editing.range.make', 'keys.toggle']);
    for (const command of COMMAND_CATALOG) {
      expect(command.label.length).toBeGreaterThan(0);
      if (keyless.has(command.id)) expect(command.defaults).toEqual([]);
      else expect(command.defaults.length).toBeGreaterThan(0);
    }
  });

  it('F13 to F24 stay unbound by default, for a programmable pedal (Solution Detail)', () => {
    const codes = COMMAND_CATALOG.flatMap((command) => command.defaults.map((gesture) => gesture.code));
    for (let n = 13; n <= 24; n++) expect(codes).not.toContain(`F${n}`);
  });

  it('findCommand looks up by id and is undefined for an unknown one', () => {
    expect(findCommand('nav.back')?.label).toBe('Back');
    expect(findCommand('not.a.command')).toBeUndefined();
  });
});

describe('COMMAND_CATALOG metadata', () => {
  it('every-static-row-has-a-group-and-surfaces', () => {
    for (const command of COMMAND_CATALOG) {
      expect(command.group, `${command.id} group`).toBeTruthy();
      expect(command.surfaces, `${command.id} surfaces`).toBeDefined();
      // A row that shows nowhere (`surfaces: []`) would need a reason comment in the catalogue, so none exists yet.
      expect(command.surfaces?.length, `${command.id} shows nowhere`).toBeGreaterThan(0);
    }
  });
});

// A row that sets `beatsFocus` is claimed in the capture phase, ahead of the control that has focus: outside the Booth that would take Space and Enter from every button and field.
describe('the focused-control row', () => {
  it('booth-focused-press: Shift+Enter and Shift+Space are listed in the Booth group on the keys sheet only (no rebind button in Settings for a key that runs nothing), and are no take key (#4175)', () => {
    const row = findCommand('booth.focused.press');
    expect(row).toMatchObject({ scope: 'booth', group: 'Booth', surfaces: ['help'] });
    expect(row?.beatsFocus).toBeUndefined();
    expect(row?.defaults).toEqual([
      expect.objectContaining({ code: 'Enter', modifiers: ['Shift'] }),
      expect.objectContaining({ code: 'Space', modifiers: ['Shift'] }),
    ]);
  });
});

describe('rows listed on the shortcut sheet only', () => {
  it('every sheet-only row clashes with any Settings row in an overlapping scope that takes its keys, so the recorder cannot take them unasked', () => {
    const sheetOnly = COMMAND_CATALOG.filter((row) => row.surfaces?.length === 1 && row.surfaces[0] === 'help');
    expect(sheetOnly.length).toBeGreaterThan(0);
    for (const row of sheetOnly) {
      for (const other of COMMAND_CATALOG.filter(
        (entry) => entry.id !== row.id && entry.surfaces?.includes('settings') && scopesOverlap(entry.scope, row.scope),
      )) {
        const keymap = defaultKeymap(COMMAND_CATALOG);
        const gesture = keymap[row.id]![0]!;
        const candidate = { ...keymap, [other.id]: [...(keymap[other.id] ?? []), gesture] };
        const clash = findConflicts(COMMAND_CATALOG, candidate).find((conflict) => conflict.commands.includes(other.id));
        expect(clash?.commands, `${other.id} would take ${row.id}'s key unasked`).toContain(row.id);
      }
    }
  });
});

describe('COMMAND_CATALOG beatsFocus', () => {
  // Back and Forward claim only with a popup over the page (App.tsx), which would otherwise keep their arrow keys (#4771).
  it('is set only on Booth rows (the two take keys), and on Back and Forward', () => {
    const nav = ['nav.back', 'nav.forward'];
    const rows = COMMAND_CATALOG.filter((command) => command.beatsFocus && !nav.includes(command.id));
    expect(COMMAND_CATALOG.filter((command) => command.beatsFocus && nav.includes(command.id))).toHaveLength(2);
    expect(rows.map((command) => command.id).sort()).toEqual(['booth.mode.switch', 'reading.toggle']);
    for (const row of rows) expect(row.scope, `${row.id} scope`).toBe('booth');
  });
});

describe('the jump menu row', () => {
  it('jump-open-row: Mod+K, global, on help and settings, not in the jump menu', () => {
    const row = findCommand('jump.open');
    expect(row?.scope).toBe('global');
    expect(row?.defaults.map((gesture) => `${gesture.modifiers.join('+')}+${gesture.code}`)).toEqual(['Mod+KeyK']);
    expect(row?.surfaces).toEqual(['help', 'settings']);
    expect(row?.surfaces).not.toContain('jumpMenu');
  });

  it('jump-page-row: Mod+F opens the jump menu scoped to the page, global, on help and settings, not in the jump menu', () => {
    const row = findCommand('jump.page');
    expect(row?.label).toBe('Search this page');
    expect(row?.scope).toBe('global');
    expect(row?.defaults.map((gesture) => `${gesture.modifiers.join('+')}+${gesture.code}`)).toEqual(['Mod+KeyF']);
    expect(row?.surfaces).toEqual(['help', 'settings']);
  });

  // #2251 item 23: Ctrl+F opens the jump menu on every page, so no page row may take Mod+F from it (Proof's find in notes did).
  it('ctrl-f-everywhere: jump.page is the only row bound to Mod+F, and no row shadows it', () => {
    const takers = COMMAND_CATALOG.filter((row) => row.defaults.some((gesture) => gesture.code === 'KeyF' && gesture.modifiers.join('+') === 'Mod'));
    expect(takers.map((row) => row.id)).toEqual(['jump.page']);
    expect(COMMAND_CATALOG.filter((row) => row.shadows?.includes('jump.page')).map((row) => row.id)).toEqual([]);
  });
});

describe('the history row', () => {
  it('history-open-row: Mod+Shift+H, global, in the jump menu, never Mod+Z', () => {
    const row = findCommand('history.open');
    expect(row?.scope).toBe('global');
    expect(row?.defaults.map((gesture) => `${gesture.modifiers.join('+')}+${gesture.code}`)).toEqual(['Mod+Shift+KeyH']);
    expect(row?.surfaces).toEqual(['jumpMenu', 'help', 'settings']);
  });
});

describe('Ctrl+Alt chords and text fields', () => {
  it('every default that is Ctrl+Alt (what AltGr sends on Windows) leaves a text field its own key', () => {
    const chords = COMMAND_CATALOG.filter((row) =>
      row.defaults.some((gesture) => gesture.modifiers.includes('Alt') && gesture.modifiers.includes('Ctrl') && gesture.code === 'Space'),
    );
    expect(chords.map((row) => row.id)).toEqual(['booth.mode.switch']);
    for (const row of chords) expect(row.fieldsKeep, row.id).toBe(true);
  });
});

describe('the undo row', () => {
  it('undo-last-row: Mod+Z, global, listed in the sheet and Settings (the jump menu lists it as the provider\'s "Undo: <label>"), and a box typed in keeps its own (#4695)', () => {
    const row = findCommand('undo.last');
    expect(row?.scope).toBe('global');
    expect(row?.defaults.map((gesture) => `${gesture.modifiers.join('+')}+${gesture.code}`)).toEqual(['Mod+KeyZ']);
    expect(row?.surfaces).toEqual(['help', 'settings']);
    expect(row?.fieldsKeep).toBe('typing');
  });
});

describe('the Booth rows', () => {
  const codes = (id: string) => findCommand(id)?.defaults.map((gesture) => [...gesture.modifiers, gesture.code].join('+'));

  it('booth-scope-rows: every Booth key is a booth row in the Booth group, on help and settings only', () => {
    const expected: Record<string, string[]> = {
      'booth.phrase.next': ['ArrowDown'],
      'booth.phrase.prev': ['ArrowUp', 'Backspace'],
      'booth.word.next': ['ArrowRight'],
      'booth.word.prev': ['ArrowLeft'],
      'booth.mode.switch': ['Alt+Ctrl+Space'],
      'booth.roll': ['KeyR'],
      'booth.view.down': ['PageDown'],
      'booth.view.up': ['PageUp'],
      // Num + and Num − moved to the next and previous voice (docs/research/2026-10-30-booth-sub-track-recording.md, section 8, decision 4).
      'booth.text.larger': ['Equal'],
      'booth.text.smaller': ['Minus'],
      ...Object.fromEntries(Array.from({ length: 10 }, (_, n) => [`booth.voice.${n}`, [`Numpad${n}`]])),
      ...Object.fromEntries(Array.from({ length: 10 }, (_, n) => [`booth.voice.${n + 10}`, [`Shift+Numpad${n}`]])),
      'booth.voice.next': ['NumpadAdd'],
      'booth.voice.prev': ['NumpadSubtract'],
      'booth.voice.list': ['NumpadDecimal'],
      'booth.exit': ['Escape'],
      'booth.voice-sample': ['KeyV'],
      'booth.pickup.next': ['KeyN'],
      'booth.pickup.prev': ['Shift+KeyN'],
    };
    for (const [id, keys] of Object.entries(expected)) {
      const row = findCommand(id);
      expect(row?.scope, id).toBe('booth');
      expect(row?.group, id).toBe('Booth');
      expect(row?.surfaces, id).toEqual(['help', 'settings']);
      expect(codes(id), id).toEqual(keys);
    }
  });

  it('space-stays-one-action: reading.toggle is "Record or stop", Space first, and no other booth row binds Space, Enter or numpad Enter', () => {
    expect(findCommand('reading.toggle')?.label).toBe('Record or stop');
    // Space stays the first gesture (the footer hint draws it); Enter and numpad Enter are the same action for the numpad (#3039).
    expect(codes('reading.toggle')).toEqual(['Space', 'Enter', 'NumpadEnter']);
    for (const code of ['Space', 'Enter', 'NumpadEnter']) {
      // A plain press: Ctrl+Alt+Space is a different gesture, the mode switch (#3445), checked below.
      const rows = COMMAND_CATALOG.filter(
        (row) => row.scope === 'booth' && row.defaults.some((gesture) => gesture.code === code && gesture.modifiers.length === 0),
      );
      expect(
        rows.map((row) => row.id),
        code,
      ).toEqual(['reading.toggle']);
    }
    expect(findConflicts(COMMAND_CATALOG, defaultKeymap(COMMAND_CATALOG, false))).toEqual([]);
  });

  it('ctrl-alt-space-switches-the-mode: Ctrl+Alt+Space is the one booth command with a modified Space, the Record / Cold read switch (#3445)', () => {
    const rows = COMMAND_CATALOG.filter(
      (row) => row.scope === 'booth' && row.defaults.some((gesture) => gesture.code === 'Space' && gesture.modifiers.length > 0),
    );
    // The other is the display-only row for Shift+Space (the focused control's own press, `booth.focused.press`), which is not a command.
    expect(rows.map((row) => row.id)).toEqual(['booth.mode.switch', 'booth.focused.press']);
    expect(findCommand('booth.mode.switch')?.defaults).toEqual([expect.objectContaining({ code: 'Space', modifiers: ['Alt', 'Ctrl'] })]);
  });

  it('no-f-or-p-bindings: no booth row binds F or P, so nothing is flagged or sent to Pickups from the Booth', () => {
    const codesInBooth = COMMAND_CATALOG.filter((row) => row.scope === 'booth').flatMap((row) => row.defaults.map((gesture) => gesture.code));
    expect(codesInBooth).not.toContain('KeyF');
    expect(codesInBooth).not.toContain('KeyP');
  });

  it('pedal-is-space-only: no booth row has a pedal or MIDI default, so the keyboard Space is the one record key', () => {
    const boothDefaults = COMMAND_CATALOG.filter((row) => row.scope === 'booth').flatMap((row) => row.defaults);
    expect(boothDefaults.filter((gesture) => gesture.source !== 'keyboard')).toEqual([]);
    // A pedal sends Space; Enter and numpad Enter are keyboard keys added for the numpad (#3039), and neither is a pedal's.
    expect(codes('reading.toggle')?.at(0)).toBe('Space');
  });

  it('typing-and-ctrl-are-ignored: no booth row defaults to Ctrl or Meta, except the Record / Cold read switch, which is Ctrl+Alt+Space (#3744)', () => {
    // The app's Ctrl chords (Ctrl+K, Ctrl+Z, Ctrl+,) are never a Booth key. The one exception is the owner's choice for the mode switch: Alt+Space is the window menu's, and Ctrl
    // with Alt is what no system shortcut of Windows takes (`reservedKeys.guard.test.ts`). Meta and `Mod` stay out of the Booth for every row.
    for (const row of COMMAND_CATALOG.filter((r) => r.scope === 'booth')) {
      for (const gesture of row.defaults) {
        for (const held of ['Meta', 'Mod'] as const) expect(gesture.modifiers as string[], `${row.id} ${held}`).not.toContain(held);
        if (row.id !== 'booth.mode.switch') expect(gesture.modifiers as string[], `${row.id} Ctrl`).not.toContain('Ctrl');
      }
    }
  });
});

describe('the Companion row', () => {
  it('the-entry-is-a-jump-menu-command: companion.open is a global Booth-group row on the jump menu, with no rail item', () => {
    const row = findCommand('companion.open');
    expect(row?.label).toBe('Open Companion');
    expect(row?.scope).toBe('global');
    expect(row?.group).toBe('Booth');
    expect(row?.surfaces).toContain('jumpMenu');
    expect(findConflicts(COMMAND_CATALOG, defaultKeymap(COMMAND_CATALOG, false))).toEqual([]);
  });
});

describe('the bookmark rows', () => {
  it('keys-are-catalogue-rows: B, Alt+] and Alt+[ are global rows (the Script page and the Booth) with the three labels and no conflict', () => {
    const rows = [findCommand('bookmark.here'), findCommand('bookmark.next'), findCommand('bookmark.prev')];
    expect(rows.map((row) => row?.label)).toEqual(['Bookmark here', 'Next bookmark', 'Previous bookmark']);
    expect(rows.map((row) => row?.scope)).toEqual(['global', 'global', 'global']);
    expect(rows.map((row) => row?.defaults.map((gesture) => [...gesture.modifiers, gesture.code].join('+')))).toEqual([
      ['KeyB'],
      ['Alt+BracketRight'],
      ['Alt+BracketLeft'],
    ]);
    expect(findConflicts(COMMAND_CATALOG, defaultKeymap(COMMAND_CATALOG, false))).toEqual([]);
  });
});

describe('the Editing rows', () => {
  const codes = (id: string) => findCommand(id)?.defaults.map((gesture) => [...gesture.modifiers, gesture.code].join('+'));
  const SAVED = [
    'workspace.play',
    'workspace.word.prev',
    'workspace.word.next',
    'workspace.paragraph.prev',
    'workspace.paragraph.next',
    'workspace.flag.prev',
    'workspace.flag.next',
  ];
  const NEW: Record<string, string[]> = {
    'editing.word.extend.prev': ['Shift+ArrowLeft'],
    'editing.word.extend.next': ['Shift+ArrowRight'],
    'editing.phrase.prev': ['Mod+ArrowLeft'],
    'editing.phrase.next': ['Mod+ArrowRight'],
    'editing.delete': ['Delete', 'Backspace'],
    'editing.mute': ['KeyM'],
    'editing.fx': ['KeyF'],
    'editing.takes.next': ['KeyT'],
    'editing.takes.prev': ['Shift+KeyT'],
    'editing.keep': ['Enter'],
    'editing.hide-others': ['KeyH'],
    'editing.strip': ['KeyS'],
    'editing.drawer': ['Mod+Shift+KeyC'],
    'editing.escape': ['Escape'],
    'editing.menu': ['Shift+F10'],
    'editing.chapter.next': ['Alt+ArrowDown'],
    'editing.chapter.prev': ['Alt+ArrowUp'],
  };

  it('existing-ids-keep-their-saved-bindings: the seven workspace rows keep id, scope and default', () => {
    const expected: Record<string, string[]> = {
      'workspace.play': ['Space'],
      'workspace.word.prev': ['ArrowLeft'],
      'workspace.word.next': ['ArrowRight'],
      'workspace.paragraph.prev': ['ArrowUp'],
      'workspace.paragraph.next': ['ArrowDown'],
      'workspace.flag.prev': ['BracketLeft'],
      'workspace.flag.next': ['BracketRight'],
    };
    expect(Object.keys(expected)).toEqual(SAVED);
    for (const id of SAVED) {
      expect(findCommand(id)?.scope, id).toBe('page');
      expect(codes(id), id).toEqual(expected[id]);
    }
  });

  // SN-E9: the workspace's keys moved with it to the Editing page; only their group label changed, so saved bindings survive.
  it('catalogue-ids-unchanged: the seven workspace rows are in the Editing group, still page scope with their defaults and labels', () => {
    for (const id of SAVED) {
      const row = findCommand(id);
      expect(row?.group, id).toBe('Editing');
      expect(row?.surfaces, id).toEqual(['help', 'settings']);
    }
    expect(findCommand('workspace.play')?.noisy).toBe(true);
    expect(SAVED.map((id) => findCommand(id)?.label)).toEqual([
      'Play or pause the chapter',
      'Previous word',
      'Next word',
      'Previous paragraph',
      'Next paragraph',
      'Previous flag',
      'Next flag',
    ]);
  });

  it('new-rows-are-page-scope-and-conflict-free: each is an Editing row on help and settings, and the catalogue has zero conflicts', () => {
    for (const [id, keys] of Object.entries(NEW)) {
      const row = findCommand(id);
      expect(row?.scope, id).toBe('page');
      expect(row?.group, id).toBe('Editing');
      expect(row?.surfaces, id).toEqual(['help', 'settings']);
      expect(codes(id), id).toEqual(keys);
    }
    for (const isMac of [false, true]) expect(findConflicts(COMMAND_CATALOG, defaultKeymap(COMMAND_CATALOG, isMac))).toEqual([]);
  });

  it('a new row repeats no default gesture of an existing page row', () => {
    // A row that names an Editing row in `shadows` (the Script's Escape) shares its key on purpose; `findConflicts` covers the rest.
    const existing = COMMAND_CATALOG.filter((row) => row.scope === 'page' && !(row.id in NEW) && !(row.shadows ?? []).some((id) => id in NEW));
    const taken = new Set(existing.flatMap((row) => codes(row.id) ?? []));
    for (const [id, keys] of Object.entries(NEW)) for (const k of keys) expect(taken.has(k), `${id} ${k}`).toBe(false);
  });
});

describe('the Script rows', () => {
  const chord = (id: string) => findCommand(id)?.defaults.map((gesture) => [...gesture.modifiers, gesture.code].join('+'));

  it('the-find-row-is-gone: Ctrl+F is the jump menu scoped to the page, so Script has no find row of its own', () => {
    expect(findCommand('script.find')).toBeUndefined();
    for (const isMac of [false, true]) expect(findConflicts(COMMAND_CATALOG, defaultKeymap(COMMAND_CATALOG, isMac))).toEqual([]);
  });

  it('search-steps: F3 and Shift+F3 step the matches the menu chose, as page rows in the Script group', () => {
    expect(chord('script.search.next')).toEqual(['F3']);
    expect(chord('script.search.prev')).toEqual(['Shift+F3']);
    for (const id of ['script.search.next', 'script.search.prev']) {
      expect(findCommand(id)?.scope, id).toBe('page');
      expect(findCommand(id)?.group, id).toBe('Script');
    }
  });

  it('keys-follow-the-mock: Left and Right step prep and Escape closes Find or the drawer, each shadowing the row that holds its key', () => {
    expect(['script.prep.prev', 'script.prep.next', 'script.escape'].map(chord)).toEqual([['ArrowLeft'], ['ArrowRight'], ['Escape']]);
    expect(findCommand('script.prep.prev')?.shadows).toEqual(['workspace.word.prev']);
    expect(findCommand('script.prep.next')?.shadows).toEqual(['workspace.word.next']);
    expect(findCommand('script.escape')?.shadows).toEqual(['editing.escape']);
  });

  it('help-and-footer-list-the-keys: each Script row is a Script-group row on help and settings, not the jump menu', () => {
    for (const id of ['script.search.next', 'script.search.prev', 'script.prep.prev', 'script.prep.next', 'script.escape']) {
      expect(findCommand(id)?.group, id).toBe('Script');
      expect(findCommand(id)?.surfaces, id).toEqual(['help', 'settings']);
    }
  });

  it('every shadows entry names a row on the same gesture, and only a page row shadows (so it wins on its page by scope priority)', () => {
    const keymap = defaultKeymap(COMMAND_CATALOG, false);
    const keys = (id: string) => new Set((keymap[id] ?? []).map((gesture) => [...gesture.modifiers, gesture.code].join('+')));
    for (const row of COMMAND_CATALOG.filter((command) => command.shadows)) {
      expect(row.scope, row.id).toBe('page');
      for (const id of row.shadows!) {
        const other = findCommand(id);
        expect(other, `${row.id} shadows ${id}`).toBeDefined();
        expect(['page', 'global'], `${row.id} shadows ${id}`).toContain(other!.scope);
        expect(
          [...keys(row.id)].some((k) => keys(id).has(k)),
          `${row.id} shares a key with ${id}`,
        ).toBe(true);
      }
    }
  });
});

// #4246: the toasts are reached by F6, and by Ctrl+F6 where a plain key is a text field's or an open dialog's; Shift+F6 (and Ctrl+Shift+F6) leaves them. Both list on the
// keys sheet and Settings.
describe('the toast keys', () => {
  it('toasts.focus is F6 and Mod+F6, toasts.leave is Shift+F6 and Mod+Shift+F6, both global and on the sheet', () => {
    const keys = (id: string) => findCommand(id)!.defaults.map((d) => [...d.modifiers, d.code].join('+'));
    expect(keys('toasts.focus')).toEqual(['F6', 'Mod+F6']);
    expect(keys('toasts.leave')).toEqual(['Shift+F6', 'Mod+Shift+F6']);
    for (const id of ['toasts.focus', 'toasts.leave']) {
      expect(findCommand(id)!.scope).toBe('global');
      // F6 reaches the toasts from every layer (keyboard walkthrough of #4253): the router lets these past a menu, popover or dialog.
      expect(findCommand(id)!.throughLayers).toBe(true);
      expect(commandsFor('help').some((c) => c.id === id)).toBe(true);
    }
  });
});
