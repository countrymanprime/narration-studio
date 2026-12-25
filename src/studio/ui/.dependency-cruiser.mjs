// Import-graph rules for src/studio/ui. Run over the real tree by
// `pnpm --dir src/studio/ui architecture` (the Nx target of the same name, part of `pnpm check`); src/architectureRules.test.ts
// proves each rule fires on a deliberate violation. A rule here is a mechanical import fact: which tokens and what looks
// right stay with design-spec-guard. Rules that need syntax rather than imports live beside this file's siblings
// (baseUiBoundary.test.ts, highlightBoundary.test.ts).
//
// The rule names appear in a failure, so each says what it protects and the comment says why.

/** @type {import('dependency-cruiser').IConfiguration} */
export default {
  forbidden: [
    {
      // Primitives are the leaves of the component tree (docs/design/design-system.md): a page or a feature
      // builds on them and never the other way round, otherwise a primitive cannot be documented or tested on its own
      // in the atlas. Stories and tests count: a story that imports a feature module needs that module's whole tree.
      // Only `src/components/` is fenced here: what a primitive may take from `src/` (types, hooks) is not decided by this rule.
      name: 'primitives-are-leaves',
      comment:
        'components/primitives/ imports nothing from a feature folder (home, manuscript, ...). Move what both need out of the feature, for example to src/.',
      severity: 'error',
      from: { path: '^src/components/primitives/' },
      to: { path: '^src/components/', pathNot: '^src/components/primitives/' },
    },
    {
      // The generated bindings are rewritten on every host API change, and everything that can be typed against the
      // wire lives behind src/api/wailsClient.ts. A component that calls the host reaches
      // it through the API client, which the mock replaces in tests and in the visual suite.
      name: 'wails-bindings-only-in-api',
      comment: 'Only src/api/ imports wailsjs/. Call the host through the API client so the mock backend covers it.',
      severity: 'error',
      from: { path: '^src/', pathNot: '^src/api/' },
      to: { path: '^wailsjs/' },
    },
    {
      // The same boundary for the Wails v3 runtime: its Events, Window and Call reach the host without the generated
      // bindings, so a component that imported it would skip the API client, and the mock backend, as surely as one that imported
      // wailsjs/. Only src/api/wailsClient.ts subscribes to host events, and src/api's tests stand in for it.
      name: 'wails-runtime-only-in-api',
      comment: 'Only src/api/ imports @wailsio/runtime. Subscribe to host events through the API client so the mock backend covers them.',
      severity: 'error',
      from: { path: '^(src|tests)/', pathNot: '^src/api/' },
      to: { path: 'node_modules/@wailsio/runtime/' },
    },
    {
      // A second guard for docs/design/design-system.md#base-ui-wrappers. The first is baseUiBoundary.test.ts, which also sees dynamic imports, vi.mock and
      // declare module; this one is the plain import graph, so an import that resolves to the package is flagged with
      // the file it came from.
      name: 'base-ui-only-in-primitives',
      comment: 'Base UI is used only inside src/components/primitives/: import the primitive instead, or add one.',
      severity: 'error',
      from: { path: '^(src|tests)/', pathNot: '^src/components/primitives/' },
      to: { path: 'node_modules/@base-ui/' },
    },
    {
      // docs/architecture/wire-contracts.md. Zod is the validation library behind `parseWire`, and only the API layer (schemas, the client, the mock
      // and their tests) knows it. A component asks for a value the API already parsed and never validates one itself,
      // and the library stays replaceable because `parseWire` is typed on Standard Schema.
      name: 'zod-only-in-api',
      comment: 'Zod is imported only under src/api/: a component uses the API client, and a new payload gets a schema in src/api/schemas/.',
      severity: 'error',
      from: { path: '^(src|tests)/', pathNot: '^src/api/' },
      to: { path: 'node_modules/zod/' },
    },
    {
      // docs/architecture/ui-state-and-journal.md#the-store-host-reads-cached. The read-model store is a cache over host reads: it learns about the host through ports and schemas and is
      // read by components, never the reverse, so it can be thrown away and tested with fakes and no page.
      name: 'studio-does-not-import-components',
      comment: 'src/studio/ imports ports and schemas, not components, the App or main. Move what both need into src/studio/ or src/ports/.',
      severity: 'error',
      from: { path: '^src/studio/' },
      to: { path: '^src/(components/|App\\.tsx$|main\\.tsx$)' },
    },
    {
      // docs/architecture/ui-state-and-journal.md#the-store-host-reads-cached, the PRD's import rules. The bridge is wired once, at the composition root (main.tsx): everything else gets a
      // port, so the mock backend and the fakes can stand in for the host. Scoped to the new folders because older components
      // still call the API client directly; their ratchet is the ports slice's.
      name: 'bridge-only-at-the-composition-root',
      comment:
        'src/studio/, src/ports/, src/fixtures/ and src/overlay/ never import src/api/wailsClient. Take the host through a port the composition root supplies.',
      severity: 'error',
      from: { path: '^src/(studio|ports|fixtures|overlay)/' },
      to: { path: '^src/api/wailsClient(\\.|/)' },
    },
    {
      // docs/architecture/ui-state-and-journal.md#the-store-host-reads-cached. A selector is a pure function of state: it imports types and other selectors only (the type-only imports
      // are compiled away, so they cost nothing at run time and keep a selector testable on its own). Covers the shared
      // helpers in src/studio/selectors/ and the page selectors that live beside their pages (`*.selectors.ts`).
      name: 'selectors-import-types-and-selectors-only',
      comment:
        'A selector imports types, other selectors and the pure text helper `src/plural.ts` only: no store, port, component or API value. Take what it needs as part of its state argument.',
      severity: 'error',
      from: { path: '^src/(studio/selectors/|.*\\.selectors\\.tsx?$)', pathNot: '\\.(test|stories)\\.tsx?$' },
      // `plural.ts` is a pure function of its arguments with no imports (it is how every page writes a count, issue 3277), so a selector may call it without losing what the
      // rule protects: it stays a pure function of state, testable on its own. It must stay import-free.
      to: { path: '^src/', pathNot: '^src/(studio/selectors/|.*\\.selectors\\.tsx?$|plural\\.ts$)', dependencyTypesNot: ['type-only'] },
    },
    {
      // docs/architecture/ui-state-and-journal.md#the-store-host-reads-cached. Ports are the typed seam over the host and fixtures are plain builders and data: neither knows a page, and
      // fixtures do not know the store either, so a builder can feed any adapter, the mock and the host alike.
      name: 'ports-and-fixtures-are-below-components',
      comment: 'src/ports/ and src/fixtures/ import no component, App or main.',
      severity: 'error',
      from: { path: '^src/(ports|fixtures)/' },
      to: { path: '^src/(components/|App\\.tsx$|main\\.tsx$)' },
    },
    {
      name: 'fixtures-do-not-import-the-store',
      comment: 'src/fixtures/ holds builders and data a port adapter can use; it never imports src/studio/.',
      severity: 'error',
      from: { path: '^src/fixtures/' },
      to: { path: '^src/studio/' },
    },
    {
      // docs/architecture/studio-shell-and-registries.md#overlay-service. The overlay service opens dialogs, confirms, toasts and announcements imperatively and renders them in the
      // existing primitives; it is a leaf above them, so it takes the primitives and nothing else of the app.
      name: 'overlay-imports-primitives-only',
      comment:
        'src/overlay/ imports components/primitives/ and nothing else in the app, except src/visibleText.ts, a leaf with no imports (the one test for "this text draws something", #4063), and, for its tests, src/test/fakeClock.ts (it imports only vitest, #4187).',
      severity: 'error',
      from: { path: '^src/overlay/' },
      to: { path: '^src/', pathNot: '^src/(overlay|components/primitives)/|^src/(visibleText|test/fakeClock)\\.ts$' },
    },
    {
      name: 'overlay-test-helpers-in-tests-only',
      comment: 'The exception above for src/test/fakeClock.ts is for test files: the overlay itself imports no test helper (#4187).',
      severity: 'error',
      from: { path: '^src/overlay/', pathNot: '\\.test\\.tsx?$' },
      to: { path: '^src/test/' },
    },
    {
      // docs/architecture/studio-shell-and-registries.md#command-providers-and-go-to. A registry is a table features add to (search sources, later contexts), so it sits below them: it takes
      // the primitives' types, the input layer and other registries, and no feature folder, or a feature's import would loop back.
      name: 'registries-import-no-feature',
      comment: 'src/registries/ imports components/primitives/, src/input/ and itself, never a feature folder. Features import registries.',
      severity: 'error',
      from: { path: '^src/registries/' },
      to: { path: '^src/', pathNot: '^src/(registries|input|components/primitives)/' },
    },
    {
      // src/web is the public demo site, built from this app and not part of it. It plugs in through src/appExtension.tsx, which it registers
      // before it loads the app; the app never names it, or the shipped build could grow a dependency on a site-only module.
      name: 'app-does-not-import-the-site',
      comment: 'src/studio/ui imports nothing from src/web. The site registers an extension (src/appExtension.tsx); add a field there for a new seam.',
      severity: 'error',
      from: { path: '^(src|tests)/' },
      to: { path: '^\\.\\./site/' },
    },
  ],
  options: {
    // Follow imports into wailsjs/ (rule 2 needs to see them) but never into packages.
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default', 'types'] },
  },
};
