// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { kindPairRows } from './kinds/kindPairs';
import { countRootRules, forcedThemeRules, parseThemes, resolveContrast, rootRules, type Theme, type TokenMap } from './tokenContrast';

// The palette guard. It reads the tokens out of styles.css, in both themes, and asserts that every colour pair
// the app draws meets WCAG 2.x: 4.5:1 for text (SC 1.4.3) and 3:1 for the marks that carry meaning without being text
// (SC 1.4.11: the highlight underline, category dots, icons). A pair is one foreground and, where there is one, the fill it
// sits on, measured over every surface it can appear on and composited the way the browser paints it (a `color-mix(...
// transparent)` tint is laid over the surface first, so a highlight on a banded reader row is judged on the darker row).
//
// KNOWN_FAILURES is the explicit ratchet of pairs that fail: it is empty (2026-10-11). An entry whose pair passes fails
// this test until it is deleted, so the list can only shrink, and adding one needs the same review as an `A11Y_DEBT` entry.

const CSS = readFileSync(join(__dirname, 'styles.css'), 'utf8');
const THEMES = parseThemes(CSS);
// The app has exactly two themes, and every surface draws with the active one (which superseded the booth's own
// forced-dark booth block of docs/design/design-system.md#base-ui-wrappers): the booth and the companion are checked by the same pairs, in both themes.
const THEME_NAMES: Theme[] = ['light', 'dark'];

// --row-selected is a table row's fill, so everything a row holds is measured on it; --reading-bg is the booth's
// reading surface, so the reader's highlights and speaker colours are measured on it too.
const SURFACES = ['bg', 'surface', 'surface-2', 'surface-3', 'row-alt', 'row-selected'] as const;
const PAGE_SURFACES = ['bg', 'surface', 'surface-2', 'row-selected'] as const;
const READING_SURFACES = ['surface', 'row-alt', 'reading-bg'] as const;

const TEXT_MIN = 4.5;
const NON_TEXT_MIN = 3;

interface PairSpec {
  id: string;
  min: number;
  fg: string;
  bg?: string;
  over: readonly string[];
  // Where the pair is drawn, for the failure message.
  where: string;
}

const text = (id: string, where: string, fg: string, over: readonly string[], bg?: string): PairSpec => ({ id, min: TEXT_MIN, fg, bg, over, where });
const mark = (id: string, where: string, fg: string, over: readonly string[], bg?: string): PairSpec => ({ id, min: NON_TEXT_MIN, fg, bg, over, where });

const tint = (token: string, percent: number) => `color-mix(in srgb, var(--${token}) ${percent}%, transparent)`;

// The entity colours, as a token name apiece. `note` is drawn in the text colour on its own tint, so it has no text pair of
// its own kind here; see highlight-note below.
const KINDS = ['character', 'place', 'org', 'review', 'lore', 'item', 'event'] as const;

// The tokens a ColourField palette is given today: the entry-type and speaker hues (the speakers alias the kinds), and the mark colours.
const COLOUR_FIELD_TOKENS = [
  ...KINDS,
  ...([1, 2, 3, 4, 5, 6, 7] as const).map((n) => `speaker-${n}` as const),
  'accent',
  'info',
  'ok',
  'warn',
  'danger',
] as const;
const COLOUR_FIELD_SURFACES = ['bg', 'surface', 'surface-2'] as const;

const PAIRS: PairSpec[] = [
  text('text', 'body text', 'var(--text)', SURFACES),
  text('text-muted', 'secondary text, labels, helper text', 'var(--text-muted)', SURFACES),
  mark('non-text', 'icons, status dots, the info icon border and decorative glyphs: the one colour for what is seen and not read', 'var(--non-text)', SURFACES),
  text('toast', 'Toast: page colour on the text colour', 'var(--bg)', ['surface'], 'var(--text)'),
  text('selection-toolbar', 'the selection toolbar: surface colour on the text colour', 'var(--surface)', ['surface'], 'var(--text)'),
  text('on-accent', 'primary button and logo: accent-contrast on accent', 'var(--accent-contrast)', ['surface'], 'var(--accent)'),
  text('on-accent-strong', 'primary button hover: accent-contrast on accent-strong', 'var(--accent-contrast)', ['surface'], 'var(--accent-strong)'),
  text('on-danger', 'filled danger button: danger-contrast on danger', 'var(--danger-contrast)', ['surface'], 'var(--danger)'),
  text('accent-link', 'the Reset link and other accent text on the page', 'var(--accent)', ['surface']),
  text('accent-strong', 'active sort header, alias text, table header on the page', 'var(--accent-strong)', SURFACES),
  text('accent-strong-on-soft', 'notice and chip text: accent-strong on accent-soft', 'var(--accent-strong)', ['surface'], 'var(--accent-soft)'),
  text(
    'nav-active',
    'active navigation item (the bar highlight): text on surface-2, and its count in text-muted',
    'var(--text)',
    ['surface'],
    'var(--surface-2)',
  ),
  mark('nav-active-bar', 'the 3 px accent bar down the active navigation item', 'var(--accent)', ['surface-2']),
  text(
    'tab-active',
    'active Settings category: accent-strong on a 10% accent tint',
    'var(--accent-strong)',
    ['surface'],
    'color-mix(in srgb, var(--accent) 10%, var(--surface))',
  ),
  text('danger', 'danger button, field error, red confirm, alerts: the text-safe danger colour', 'var(--danger-text)', PAGE_SURFACES),
  text(
    'danger-on-soft',
    'danger button hover, MISREAD word, alert and last-completed badge: danger text on review-soft',
    'var(--danger-text)',
    ['surface', 'surface-2'],
    'var(--review-soft)',
  ),
  text('warn', 'the warn text in Settings and the Teleprompter status: the text-safe warn colour', 'var(--warn-text)', PAGE_SURFACES),
  text(
    'warn-on-tint',
    'UnresolvedCreditsWarning: warn text on its 10% warn tint over the surface',
    'var(--warn-text)',
    ['surface'],
    'color-mix(in srgb, var(--warn) 10%, var(--surface))',
  ),
  text('warn-on-accent-soft', 'SKIPPED word in the inline diff: warn text on accent-soft', 'var(--warn-text)', ['surface-2'], 'var(--accent-soft)'),
  text('info', 'the text-safe info colour on the page', 'var(--info-text)', PAGE_SURFACES),
  text('ok', 'a rule met on Master & QC: the text-safe ok colour', 'var(--ok-text)', PAGE_SURFACES),
  text('info-on-place-soft', 'EXTRA word in the inline diff: info text on place-soft', 'var(--info-text)', ['surface-2'], 'var(--place-soft)'),
  ...KINDS.map((kind) =>
    text(
      `highlight-${kind}`,
      `Highlight (${kind}): the derived kind text colour on the kind's own 20% tint`,
      `var(--${kind}-text)`,
      READING_SURFACES,
      tint(kind, 20),
    ),
  ),
  text('highlight-note', 'Highlight (note): the text colour on the note tint', 'var(--text)', READING_SURFACES, tint('note', 20)),
  text(
    'highlight-search',
    "Highlight (search): the derived search text colour on the search kind's own 20% tint",
    'var(--search-text)',
    READING_SURFACES,
    tint('search', 20),
  ),
  text('badge-character', 'entity badge (Character): the derived text colour on the soft fill', 'var(--character-text)', ['surface'], 'var(--character-soft)'),
  text('badge-place', 'entity badge (Place)', 'var(--place-text)', ['surface'], 'var(--place-soft)'),
  text('badge-org', 'entity badge (Organization)', 'var(--org-text)', ['surface'], 'var(--org-soft)'),
  text('badge-review', 'entity badge (Review)', 'var(--review-text)', ['surface'], 'var(--review-soft)'),
  text(
    'result-exported',
    'Results badge "Exported": the derived Character text colour on an 18% Character tint',
    'var(--character-text)',
    ['surface', 'surface-2'],
    tint('character', 18),
  ),
  ...(['lore', 'item', 'event'] as const).map((kind) =>
    text(
      `badge-${kind}`,
      `entity badge (${kind}): the derived kind text colour on an 18% mix into the surface`,
      `var(--${kind}-text)`,
      ['surface'],
      `color-mix(in srgb, var(--${kind}) 18%, var(--surface))`,
    ),
  ),
  ...[...KINDS, 'note', 'search'].map((kind) => mark(`mark-${kind}`, `the ${kind} highlight underline and category dot`, `var(--${kind})`, READING_SURFACES)),
  mark('mark-warn', 'the Editing status dot and meter segment, and the dotted underline of a skipped word: warn on the surface', 'var(--warn)', ['surface']),
  mark('mark-info', 'the Recording status dot and meter segment: info on the surface', 'var(--info)', ['surface']),
  // LevelMeter's zones: aliases of --non-text/--ok/--warn/--danger (src/styles.css), each already a declared
  // pair above; a dedicated row per zone protects the meter's own contrast if a later change breaks the alias.
  mark('meter-floor', 'LevelMeter: the below-floor zone, drawn as dim as an icon or a dot', 'var(--meter-floor)', ['surface']),
  mark('meter-body', 'LevelMeter: the safe recording zone', 'var(--meter-body)', ['surface']),
  mark('meter-hot', 'LevelMeter: the zone approaching the peak ceiling', 'var(--meter-hot)', ['surface']),
  mark('meter-over', 'LevelMeter: the zone at or over the peak ceiling', 'var(--meter-over)', ['surface']),
  // The status soft fills (rebuilt token batch)
  // are opaque, so a pill in a selected row is measured there as well as on the card.
  ...(
    [
      ['ok', 'success'],
      ['warn', 'warning'],
      ['info', 'info'],
      ['danger', 'danger'],
    ] as const
  ).map(([tone, name]) =>
    text(
      `${tone}-soft`,
      `status pill and board cell (${name}): ${tone} text on the opaque ${tone} soft fill`,
      `var(--${tone}-text)`,
      ['surface', 'surface-2', 'row-selected'],
      `var(--${tone}-soft)`,
    ),
  ),
  // The rebuilt token batch (SN-F2): the pairs the new tokens create. The soft status fills are measured above
  // (`<tone>-soft`); these are the two border weights and the focus ring, which are marks, not text.
  mark('line-strong', 'the control, segmented-group, chip and kbd border on the card', 'var(--line-strong)', ['surface']),
  mark('radio-rim', 'the rim of a radio button that is not chosen, on the card (#4390)', 'var(--line-strong)', ['surface']),
  mark('switch-off-rim', 'the track rim of a switch that is off, on the card (#4390)', 'var(--line-strong)', ['surface']),
  mark('btn-line', 'the default button outline on the card', 'var(--btn-line)', ['surface']),
  mark('focus', 'the keyboard focus ring (:focus-visible) on the page, the card and a raised surface', 'var(--focus)', PAGE_SURFACES),
  text('booth-script', "the booth's script and its muted past paragraphs on the reading surface", 'var(--text-muted)', ['reading-bg']),
  text('rec', "the booth's REC pill: rec text on the rec fill", 'var(--rec-text)', ['surface'], 'var(--rec-fill)'),
  text('toast-tokens', 'Toast: the inverted pair', 'var(--toast-text)', ['surface'], 'var(--toast-bg)'),
  mark('waveform', "Proof's waveform bars on the card", 'var(--waveform)', ['surface']),
  mark('ok-zone-tick', "Master's book-consistency band: an accent chapter tick on the ok target zone", 'var(--accent)', ['surface'], 'var(--ok-zone)'),
  // The kind registry (kinds/kindMap.ts): every mark and chip of every kind, in each colour it is drawn in. The text rows are 4.5:1, the
  // line rows 3:1 (the wavy, double, thin and dotted underlines, the dashed box, the insertion bar and a dashed chip's border), on the
  // surfaces the mark sits on (the reader's, or the card and the table's for a chip) and on the mark's own fill.
  ...kindPairRows().map((row) => {
    const over =
      row.scope === 'reading' ? READING_SURFACES : row.scope === 'card' ? (['surface'] as const) : (['surface', 'surface-2', 'row-selected'] as const);
    return row.role.endsWith('text') ? text(row.id, row.where, row.fg, over, row.bg) : mark(row.id, row.where, row.fg, over, row.bg);
  }),
  // Per-speaker dialogue colours: --speaker-1..7 alias the seven entity-kind tokens above, so these
  // rows are already covered by the highlight-<kind> pairs; a dedicated row per alias protects SpeakerTag/Highlight's
  // speaker use specifically, the same reasoning as the meter-zone rows above.
  ...([1, 2, 3, 4, 5, 6, 7] as const).map((n) =>
    text(
      `speaker-${n}`,
      `SpeakerTag/Highlight (speaker ${n}): the derived kind text colour on the speaker chip's own 20% tint`,
      `var(--speaker-${n}-text)`,
      SURFACES,
      tint(`speaker-${n}`, 20),
    ),
  ),
  // ColourField's palette (components/primitives/ColourField.tsx): every token the three palettes offer (entry types, marks, speakers). The chosen
  // swatch carries a check in --surface, a mark read against the hue under it; the hue itself is a mark on the page, the card or a raised surface;
  // and the chosen ring is a 2 px border in --text. A hue that fails the check row moves the check off the swatch, onto a --text badge.
  ...COLOUR_FIELD_TOKENS.flatMap((token) => [
    mark(
      `colour-field-check-${token}`,
      `ColourField: the chosen check in the surface colour on a ${token} swatch`,
      'var(--surface)',
      ['surface'],
      `var(--${token})`,
    ),
    mark(`colour-field-swatch-${token}`, `ColourField: a ${token} swatch on the surface its row or popover sits on`, `var(--${token})`, COLOUR_FIELD_SURFACES),
  ]),
  mark('colour-field-ring', 'ColourField: the 2 px ring around the chosen swatch', 'var(--text)', COLOUR_FIELD_SURFACES),
];

interface KnownFailure {
  themes: Theme[];
  fixedBy: string;
}

// Empty since the status text phase (docs/design/colour-and-contrast.md): an entry is a known failure, names how and when it
// gets fixed, and needs the same review as an `A11Y_DEBT` entry.
const KNOWN_FAILURES: Record<string, KnownFailure> = {};
// Counted per pair and theme: a pair failing in both themes is two failures, not one.
const MAX_KNOWN_FAILURES = 0;

interface Measured {
  ratio: number;
  over: string;
}

function worstOf(tokens: TokenMap, spec: PairSpec): Measured {
  return spec.over
    .map((over) => ({ over, ratio: resolveContrast(tokens, { fg: spec.fg, bg: spec.bg, over }) }))
    .reduce((worst, next) => {
      // A ratio that is not a number must fail, not lose the comparison and let the pair pass.
      if (Number.isNaN(next.ratio)) throw new Error(`${spec.id}: the contrast over --${next.over} is not a number`);
      return next.ratio < worst.ratio ? next : worst;
    });
}

const failing = (spec: PairSpec, theme: Theme) => worstOf(THEMES[theme], spec).ratio < spec.min;

describe('the token parser sees every :root rule of styles.css', () => {
  it('finds the same number of rules as the file declares', () => {
    expect(rootRules(CSS).length).toBe(countRootRules(CSS));
    expect(Object.keys(THEMES.light).length).toBeGreaterThan(30);
    expect(THEMES.dark.surface).not.toBe(THEMES.light.surface);
  });

  it('finds no rule outside the two theme blocks that forces a colour scheme or repaints a theme colour', () => {
    // A scoped palette (the booth's old `[data-surface='booth']` block) would be drawn whatever the narrator's theme is,
    // and no pair below would measure it.
    expect(forcedThemeRules(CSS)).toEqual([]);
    expect(forcedThemeRules(readFileSync(join(__dirname, 'components.css'), 'utf8'), CSS)).toEqual([]);
  });
});

describe('every declared pair meets its minimum contrast, in every theme', () => {
  for (const theme of THEME_NAMES) {
    for (const spec of PAIRS) {
      const known = KNOWN_FAILURES[spec.id]?.themes.includes(theme);
      if (known) continue;
      it(`${spec.id} (${theme}) is at least ${spec.min}:1`, () => {
        const { ratio, over } = worstOf(THEMES[theme], spec);
        expect(ratio, `${spec.where}: ${ratio.toFixed(2)}:1 over --${over} in the ${theme} theme`).toBeGreaterThanOrEqual(spec.min);
      });
    }
  }
});

describe('the ratchet of known failures', () => {
  it('only lists pairs that exist, in a theme, with the phase that fixes them', () => {
    const ids = new Set(PAIRS.map((spec) => spec.id));
    for (const [id, entry] of Object.entries(KNOWN_FAILURES)) {
      expect(ids.has(id), `${id} is not a declared pair`).toBe(true);
      expect(entry.themes.length, id).toBeGreaterThan(0);
      expect(entry.fixedBy.length, `${id} needs the phase that fixes it`).toBeGreaterThan(5);
    }
  });

  it('lists a pair only while it still fails: fix it, then delete its entry', () => {
    const fixed = Object.entries(KNOWN_FAILURES).flatMap(([id, entry]) =>
      entry.themes
        .filter(
          (theme) =>
            !failing(
              PAIRS.find((spec) => spec.id === id)!,
              theme,
            ),
        )
        .map((theme) => `${id} (${theme})`),
    );
    expect(fixed, 'these pairs now pass: delete them from KNOWN_FAILURES and lower MAX_KNOWN_FAILURES').toEqual([]);
  });

  it('is exactly as long as MAX_KNOWN_FAILURES says, so a deleted entry cannot be replaced by a new one', () => {
    // Each phase that deletes entries lowers MAX_KNOWN_FAILURES by the same number.
    const failures = Object.values(KNOWN_FAILURES).reduce((total, entry) => total + entry.themes.length, 0);
    expect(failures).toBe(MAX_KNOWN_FAILURES);
  });

  it('declares every pair once', () => {
    const ids = PAIRS.map((spec) => spec.id);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });
});

describe('a highlight nested once in another highlight stays at AA', () => {
  // ParagraphView nests a mark inside a mark where annotations overlap (an alias inside a longer name, an entity inside a
  // note), so the inner text sits on two tints. Two 20% tints of one colour composite to 36%; an inner kind over any other
  // outer kind is a mix of two colours. The single-tint pairs above do not see this: at a 50% mix the derived text was about
  // 4.4:1 (4.37 to 4.50) in the dark theme, which axe found in the reader. Two is the most the readers stack (`planTints`,
  // #139); what a third layer and a lit row come to is measured in the next describe.
  for (const theme of THEME_NAMES) {
    it(`an entity's text on its own tint over any other highlight's tint is at least ${TEXT_MIN}:1 (${theme})`, () => {
      const failures: string[] = [];
      for (const inner of KINDS) {
        for (const outer of [...KINDS, 'note']) {
          for (const over of READING_SURFACES) {
            const bg = `color-mix(in srgb, var(--${inner}) 20%, ${tint(outer, 20)})`;
            const ratio = resolveContrast(THEMES[theme], { fg: `var(--${inner}-text)`, bg, over });
            // `!(ratio >= min)` fails a ratio that is not a number instead of letting it pass the comparison.
            if (!(ratio >= TEXT_MIN)) failures.push(`${inner} in ${outer} over --${over}: ${ratio.toFixed(2)}:1`);
          }
        }
      }
      expect(failures, 'a highlight nested in another loses contrast: strengthen the derived --<kind>-text tokens').toEqual([]);
    });
  }
});

describe('placeholder text', () => {
  // A placeholder is text (WCAG 1.4.3), and axe does not test it. Tailwind's preflight draws it at 50% of the field's text
  // colour, about 3.2:1 in the light theme, so styles.css sets it to the muted text colour, which the `text-muted` pair holds
  // to 4.5:1 on every surface. This reads the source; that the rule wins in a browser (it is in the `base` layer with the
  // preflight rule it replaces, and more specific) was checked on every state that shows a field, in both themes.
  it('is drawn in --text-muted at full opacity for inputs and textareas', () => {
    const rules = [...CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*::placeholder[^{}]*)\{([^}]*)\}/g)];
    const muted = rules.filter(
      ([, selector, body]) =>
        /input::placeholder/.test(selector) &&
        /textarea::placeholder/.test(selector) &&
        /(?<![-\w])color:\s*var\(--text-muted\)/.test(body) &&
        /opacity:\s*1\b/.test(body),
    );
    expect(muted.length, 'styles.css needs one rule: input::placeholder, textarea::placeholder { color: var(--text-muted); opacity: 1 }').toBe(1);
  });
});

describe('the text ramp keeps its order', () => {
  // Contrast against the same surface must step down text, then muted, then the non-text mark: equal levels would mean the
  // hierarchy the palette exists to give the eye has collapsed.
  it('text is stronger than muted, and muted stronger than the non-text mark, on every surface, in every theme', () => {
    for (const theme of THEME_NAMES) {
      for (const over of SURFACES) {
        const contrast = (token: string) => resolveContrast(THEMES[theme], { fg: `var(--${token})`, over });
        expect(contrast('text'), `--text vs --text-muted over --${over} (${theme})`).toBeGreaterThan(contrast('text-muted'));
        expect(contrast('text-muted'), `--text-muted vs --non-text over --${over} (${theme})`).toBeGreaterThan(contrast('non-text'));
      }
    }
  });
});

// Every colour token the source uses as a text colour must have a declared pair, so a new text colour cannot ship
// unmeasured. `text-[var(--x)]`, `color: 'var(--x)'` and a `color:` declaration in a stylesheet all count.
const NO_TEXT_PAIR: Record<string, string> = {
  'non-text': 'the colour of icons, status dots and decorative glyphs, held to 3:1 as a mark and never the colour of text that carries information',
  // Not an app token: the report preview's stylesheet in api/productionMock.ts copies the host page's own `--muted`
  // (desktop/internal/productionreport/report.html.tmpl), which lives inside the iframe and is not in styles.css.
  muted: "the status report page's label colour, its own variable inside the preview iframe: #5c5c66 on #ffffff is 6.61:1 and #a8a8b3 on #16161a 7.66:1",
};

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

// `text-[var(--x)]`, `text-[color:var(--x)]`, `text-(--x)`, and a `color:` that is not `background-color:` or `border-color:`.
const TEXT_COLOUR = /text-\[(?:color:)?var\(--([a-z0-9-]+)\)\]|text-\(--([a-z0-9-]+)\)|(?<![-\w])color:\s*['"`]?var\(--([a-z0-9-]+)\)/g;

// How many times each source file draws a `color` with each token, keyed by the path under src/.
function textColourUses(): Map<string, Record<string, number>> {
  const uses = new Map<string, Record<string, number>>();
  for (const file of sourceFiles(__dirname)) {
    const perFile: Record<string, number> = {};
    for (const match of readFileSync(file, 'utf8').matchAll(TEXT_COLOUR)) {
      const token = match[1] ?? match[2] ?? match[3];
      perFile[token] = (perFile[token] ?? 0) + 1;
    }
    if (Object.keys(perFile).length > 0) uses.set(relative(__dirname, file).split(sep).join('/'), perFile);
  }
  return uses;
}

const tokensUsedAsText = (): Set<string> => new Set([...textColourUses().values()].flatMap((perFile) => Object.keys(perFile)));

// `--non-text` (3:1) is the colour of what is seen and not read, so it has no text pair. Every place the source uses it is
// listed here, per file, with what it draws: a label or a count that lands on it would read at 3:1 and belongs on
// --text-muted, so a new use fails this list until someone adds it with a reason. All mentions count, not only a `color`
// (a conditional, a fallback or a colour map slips past a pattern for text colours). Whether a listed use really is an icon,
// a dot or a decorative glyph is the reviewer's call: the test only makes every use visible.
const NON_TEXT_USES: Record<string, { count: number; what: string }> = {
  'components/master/DeliveryProfilePanel.tsx': { count: 1, what: 'the ear icon beside a rule the narrator checks by listening' },
  'components/production/ChapterTrackPanel.tsx': {
    count: 2,
    what: "the panel header's track dot: its fill when the track has no colour, its ring when there is no track or it is missing",
  },
  'components/layout/EngineChip.tsx': { count: 2, what: "the header chip dot when no DAW file is linked, and the Built-in chip's dot" },
  'components/primitives/HeaderChip.stories.tsx': { count: 1, what: "the QuietDot story's dot, the engine chip's when no DAW file is linked" },
  'components/primitives/Tooltip.tsx': { count: 1, what: 'the border of the info icon' },
  'components/primitives/HelpButton.tsx': { count: 1, what: "the ring of the help '?', the same as Tooltip's info icon" },
  'components/production/target/TargetInfoButton.tsx': { count: 1, what: "the ring of the Recording tile's info mark, the same as Tooltip's" },
  'components/tracks/TreeRowParts.tsx': { count: 1, what: 'the dot or folder icon of a track that has no colour' },
  'styles.css': { count: 1, what: "LevelMeter's below-floor zone: --meter-floor is a derived alias of --non-text, not text" },
};

function nonTextMentions(): Record<string, number> {
  const mentions: Record<string, number> = {};
  for (const file of sourceFiles(__dirname)) {
    const count = readFileSync(file, 'utf8').split('var(--non-text)').length - 1;
    if (count > 0) mentions[relative(__dirname, file).split(sep).join('/')] = count;
  }
  return mentions;
}

describe('no text colour ships without a declared pair', () => {
  it('measures every token the source draws text with', () => {
    // Only a text pair (4.5:1) measures a text colour: a mark pair (3:1) does not make its token safe to read.
    const measured = new Set(
      PAIRS.filter((spec) => spec.min === TEXT_MIN).flatMap((spec) => [...spec.fg.matchAll(/var\(--([a-z0-9-]+)\)/g)].map((match) => match[1])),
    );
    const unmeasured = [...tokensUsedAsText()].filter((token) => !measured.has(token) && !(token in NO_TEXT_PAIR));
    expect(unmeasured, 'declare a pair for each of these in PAIRS, or list it in NO_TEXT_PAIR with a reason').toEqual([]);
  });

  it('keeps NO_TEXT_PAIR honest', () => {
    const used = tokensUsedAsText();
    for (const [token, reason] of Object.entries(NO_TEXT_PAIR)) {
      expect(reason.length, token).toBeGreaterThan(10);
      expect(used.has(token), `${token} is no longer used as text: delete it from NO_TEXT_PAIR`).toBe(true);
    }
  });

  it('draws no text in a Tailwind palette colour or a literal colour: only tokens have a measured pair', () => {
    // `text-red-400` in Results.tsx was 2.89:1 on white in the light theme, because a palette colour is no token: no pair
    // measures it and the dark theme never changes it. This catches a palette utility, an arbitrary text colour that is not a
    // `var()`, and a literal `color:` in a style object or stylesheet.
    const palette =
      'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe';
    const functions = 'rgba?|hsla?|hwb|lab|lch|oklab|oklch|color';
    const literal = new RegExp(
      [
        String.raw`\btext-(?:(?:${palette})-\d{2,3}|white|black)\b`,
        String.raw`\btext-\[(?:#[0-9a-fA-F]{3,8}|(?:${functions})\(|color:(?!var\())`,
        String.raw`(?<![-\w])color:\s*['"\x60]?(?:#[0-9a-fA-F]{3,8}\b|(?:${functions})\(|white\b|black\b)`,
      ].join('|'),
      'g',
    );
    // Not src/api: mock and wire data (a track's `color: '#3F6EA6'`) is not a text colour.
    const offenders = sourceFiles(__dirname)
      .filter((file) => !relative(__dirname, file).startsWith('api'))
      .flatMap((file) => [...readFileSync(file, 'utf8').matchAll(literal)].map((match) => `${relative(__dirname, file).split(sep).join('/')}: ${match[0]}`));
    expect(offenders, 'use a token from styles.css, with a declared pair').toEqual([]);
  });

  it('uses --non-text only where an icon, a dot or a glyph is listed', () => {
    const listed = Object.fromEntries(Object.entries(NON_TEXT_USES).map(([file, use]) => [file, use.count]));
    expect(nonTextMentions(), 'a label or a count belongs on --text-muted; list only an icon, a dot or a glyph, with what it is').toEqual(listed);
  });

  it('says what every listed --non-text use draws', () => {
    for (const [file, use] of Object.entries(NON_TEXT_USES)) expect(use.what.length, file).toBeGreaterThan(10);
  });
});

// Alignment audit cause K: the dark skeleton was --surface-2 on --surface, about 1.1:1, so a loading page looked blank. A loading block is
// not text and has no WCAG minimum; the light theme's is the one the audit found plainly visible, so the dark one must stand out at least as
// much, the block and its sweep band each, over the card and the page.
describe('the loading skeleton shows in the dark theme', () => {
  for (const token of ['skeleton', 'skeleton-sweep'])
    for (const over of ['surface', 'bg'])
      it(`--${token} over --${over} stands out at least as much in dark as in light`, () => {
        const ratio = (theme: Theme) => resolveContrast(THEMES[theme], { fg: `var(--${token})`, over });
        expect(ratio('dark')).toBeGreaterThanOrEqual(ratio('light'));
      });
});

// `planTints` (components/primitives/tintStack.ts) paints at most two fills, one on a lit row, and turns the words to --text
// once three layers want one. These are the stacks that leaves: entity tints are 20%, the Script's highlight marks 22%, and
// a lit row is --accent-soft ("this just changed", the bookmark just gone to).
describe('the deepest highlight stacks the readers draw stay at AA', () => {
  const MARKS = ['accent', 'info', 'ok', 'warn', 'danger', 'org'] as const;
  const FILLS = [...[...KINDS, 'note', 'search'].map((token) => [token, 20] as const), ...MARKS.map((token) => [token, 22] as const)];
  const over = ([token, percent]: readonly [string, number], under: string) => `color-mix(in srgb, var(--${token}) ${percent}%, ${under})`;
  const TWO = FILLS.flatMap((under) => FILLS.map((top) => over(top, over(under, 'transparent'))));
  const ONE = FILLS.map((fill) => over(fill, 'transparent'));
  const low = (theme: Theme, fg: string, backgrounds: string[], surfaces: readonly string[]) =>
    backgrounds.flatMap((bg) =>
      surfaces.flatMap((surface) => {
        const ratio = resolveContrast(THEMES[theme], { fg: `var(${fg})`, bg, over: surface });
        return ratio >= TEXT_MIN ? [] : [`${fg} on ${bg} over --${surface}: ${ratio.toFixed(2)}:1`];
      }),
    );
  for (const theme of THEME_NAMES) {
    it(`three or more layers: the body text over any two fills (${theme})`, () => {
      expect(low(theme, '--text', TWO, READING_SURFACES)).toEqual([]);
    });

    // Two layers leave the words their colour: an entry's name on its own tint under one of the Script's marks.
    it(`a name's text on its own tint under one mark (${theme})`, () => {
      const failures = KINDS.flatMap((kind) =>
        low(
          theme,
          `--${kind}-text`,
          MARKS.map((mark) => over([mark, 22], tint(kind, 20))),
          ['surface'],
        ),
      );
      expect(failures).toEqual([]);
    });

    // A Find match is innermost and keeps its colour and its fill, over one mark's.
    it(`a Find match over two marks (${theme})`, () => {
      const stacks = MARKS.map((mark) => over(['search', 20], over([mark, 22], 'transparent')));
      expect(low(theme, '--search-text', stacks, ['surface'])).toEqual([]);
    });

    // The Script's lit row keeps one fill: a mark's (a name's words over it keep their colour) or a name's own.
    it(`a lit row with one fill (${theme})`, () => {
      const marks = MARKS.map((mark) => over([mark, 22], 'transparent'));
      const failures = [
        ...low(theme, '--text', ONE, ['accent-soft']),
        ...KINDS.flatMap((kind) => low(theme, `--${kind}-text`, [...marks, tint(kind, 20)], ['accent-soft'])),
        ...low(theme, '--search-text', [tint('search', 20)], ['accent-soft']),
      ];
      expect(failures).toEqual([]);
    });
  }
});
