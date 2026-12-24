import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import tailwind from 'eslint-plugin-tailwindcss';
import globals from 'globals';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'playwright-report/**', 'test-results/**', 'wailsjs/**', 'storybook-static/**', 'screenshots/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  tailwind.configs.recommended,
  { settings: { tailwindcss: { cssConfigPath: path.join(__dirname, 'src', 'styles.css') } } },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // Only the classic hook rules: eslint-plugin-react-hooks 7's `recommended` adds the React
      // Compiler rules (set-state-in-effect, refs, purity...), which need their own cleanup pass.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'tailwindcss/no-custom-classname': 'off',
      // Tailwind 4 syntax-preference rules: `[var(--x)]` and `(--x)` are both valid, so don't
      // churn hundreds of class strings just to switch spelling.
      'tailwindcss/enforces-canonical-classname': 'off',
      'tailwindcss/no-unnecessary-arbitrary-value': 'off',
    },
  },
  // #4187: a fake clock that also follows real time (`shouldAdvanceTime`) moves on by itself on a loaded machine, so a test that stops the clock just short
  // of a limit ("not yet at `LIMIT - 1`") fails there and passes alone. Such a test uses `installTestClock()` (src/test/fakeClock.ts).
  {
    files: ['src/**/*.test.{ts,tsx}'],
    // These two still wait on the real clock inside the fake one (#4381); the list only shrinks.
    ignores: ['src/components/booth/page/BoothNextPage.listeningOwner.test.tsx', 'src/components/booth/record/recordLive.test.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "Program:has(Property[key.name='shouldAdvanceTime']) CallExpression[callee.property.name=/^advanceTimersByTime/] BinaryExpression[operator='-']",
          message:
            'This fake clock also follows real time (shouldAdvanceTime), so stopping it just short of a limit fails under load. Use installTestClock() from src/test/fakeClock.ts (#4187).',
        },
      ],
    },
  },
);
