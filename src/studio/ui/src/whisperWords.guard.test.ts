// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { mayHold } from './test/firstLook';

// Class guard for issue 4923 (the designer's ruling): the narrator reads "transcription model" for what turns a recording into text and "live
// model" for what follows the voice in the Booth, never "Whisper". It stays where it names one of two things to choose between (the Live
// engine) and in licence and publisher facts. An allowed sentence that is gone fails too, so the list only shrinks.
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  'components/booth/useTeleprompterSession.ts': ['Whisper', 'OpenAI Whisper, run on this computer - the default'],
  'components/settings/registry/rows.ts': [
    'Whisper',
    'Follows your voice in the Booth while you record. Whisper runs everywhere; Moonshine is quicker and Windows only.',
  ],
  'api/providersMock.ts': ['Whisper'],
  'api/coverageMock.ts': ['CTranslate2 conversion of OpenAI Whisper large-v3-turbo, published by Systran.'],
  'api/mockHost/assets.ts': ['CTranslate2 conversion of OpenAI Whisper small, published by Systran.'],
};

const SRC = join(__dirname);
function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    // The interaction-feedback rows are notes for developers, never drawn.
    if (statSync(path).isDirectory()) {
      if (name !== 'interactionFeedback') yield* sources(path);
    } else if (/\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name)) yield path;
  }
}

/** The text of every string, template part and JSX text that says Whisper. */
function said(path: string, text: string): string[] {
  // Almost no file has the word, and parsing them all took the test to its time limit (#5068).
  if (!mayHold(text, /Whisper/)) return [];
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if ((ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) && /\bWhisper\b/.test(node.text)) found.push(node.text.trim());
    node.forEachChild(visit);
  };
  visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
  return found;
}

describe('the word Whisper', () => {
  it('is found in a string, a template and JSX text, and not in a comment or a name', () => {
    expect(said('a.tsx', "const a = 'Whisper model'; const b = `the ${c} Whisper`; const d = <p>Whisper</p>;")).toEqual([
      'Whisper model',
      'Whisper',
      'Whisper',
    ]);
    expect(said('a.ts', "const a = 'Whi\\u0073per model';")).toEqual(['Whisper model']);
    expect(said('a.ts', "// Whisper\nimport x from './WhisperModelPrompt'; const id = 'whisper:small';")).toEqual([]);
  });

  it('is in no sentence the narrator reads', () => {
    const actual: Record<string, string[]> = {};
    for (const path of sources(SRC)) {
      const found = said(path, readFileSync(path, 'utf8'));
      if (found.length > 0) actual[relative(SRC, path).split(sep).join('/')] = found;
    }
    expect(actual).toEqual(ALLOWED);
  });
});
