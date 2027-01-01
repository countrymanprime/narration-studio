// The guard for the owner's rule "nothing sends the narrator out of the app" (#5053, product-rules.md). It reads the product's
// sentences (string literals and JSX text) and finds the ones that tell the narrator to do something somewhere else: restart
// REAPER, save the project in the DAW, press Edit > Undo there, run a script.
//
// in-app-baseline.json is the list of the ones that exist. It only shrinks: a sentence that is not in it fails, and so does an
// entry whose sentence is gone. `todo` still owes an in-app action; `limits` are the cases the app cannot do, each with its reason.
//
//   node scripts/ci/in-app.mjs            prints what differs from the list (in-app.test.mjs runs this in the repo-scripts check)
//   node scripts/ci/in-app.mjs --write    rewrites `todo` from the code, keeping `limits`

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readTrackedText, trackedFiles } from './layout.mjs';

export const BASELINE_FILE = join(dirname(fileURLToPath(import.meta.url)), 'in-app-baseline.json');

// What ships and can speak to the narrator. Tests, stories, mocks and fixtures write the host's sentences again, so they are left out.
const PRODUCT = /^src\/studio\/(desktop|integrations|sidecars|libs\/python|ui\/src)\/.*\.(go|lua|py|tsx?)$/;
// ui/src/ports describes each port call for its tests, and icons.catalog.ts says where an icon is used: neither is shown to the narrator.
const NOT_PRODUCT = /(\/ui\/src\/ports\/|\/icons\.catalog\.ts|_test\.go|\.(test|stories)\.tsx?|[Mm]ock\w*\.tsx?|Fixtures?\.ts|\/(test_[^/]*|[^/]*_test\.py)|\/(tests?|testdata|fixtures|mocks?|__tests__|bindings|testkit)\/)/;
export const isProduct = (file) => PRODUCT.test(file) && !NOT_PRODUCT.test(file);

const PLACE = String.raw`(?:REAPER|Audacity|(?:the|your) DAW|\$\{[\w.]*(?:daw|Daw)[\w.]*\}|%s|%\[1\]s)`;
const VERB = String.raw`(?:add|arm|change|check|choose|close|delete|import|install|leave|look|move|name|open|press|put|render|restart|save|select|set|shorten|start|stop|turn|undo|use)`;
// A verb counts where it starts an instruction: at the start of the sentence or after a stop, a comma, "then", "and" or "or".
const INSTRUCTION = String.raw`(?:^|[.:;,!?)] +|\b(?:then|and|or) +)`;
const SENDS = [
  /Edit > Undo/,
  /\b(?:restart|start|open) (?:REAPER|Audacity|the DAW)\b/i,
  new RegExp(String.raw`${INSTRUCTION}${VERB}\b[^.:;!?]{0,70}?\b(?:in|from) ${PLACE}`, 'i'),
  new RegExp(String.raw`${INSTRUCTION}(?:undo|change|delete|restore|arm|turn|choose|save)\b[^.:;!?]{0,40}\bthere\b`, 'i'),
  /\bin (?:the|your) DAW (?:itself|yourself)\b/i,
  /\bfrom this app[’']s (?:REAPER|DAW) folder\b/i,
  /\b(?:File Explorer|Windows Settings|Load ReaScript|Actions list)\b/,
];

const LITERAL = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*|--|#|\{\/\*)/;

/** The sentences of a file that send the narrator somewhere else. */
export function findSends(file, text) {
  const found = [];
  for (const line of text.split('\n')) {
    if (COMMENT_LINE.test(line)) continue;
    const code = line.replace(/\s(?:\/\/|--) .*$/, '');
    const sentences = [...code.matchAll(LITERAL)].map((match) => match[0].slice(1, -1));
    // JSX text: the words between two tags, or a line of a .tsx file that is nothing but prose.
    if (file.endsWith('.tsx')) {
      sentences.push(...[...code.replace(LITERAL, '""').matchAll(/>([^<>{}]{8,})</g)].map((match) => match[1]));
      if (!/[=({};<>"'`]/.test(code)) sentences.push(code);
    }
    for (const sentence of sentences) {
      const words = sentence.trim();
      if (words.includes(' ') && SENDS.some((pattern) => pattern.test(words))) found.push(words);
    }
  }
  return found;
}

/** Every product sentence that sends the narrator away, by file, in a fixed order. */
export function scan(files = trackedFiles().filter(isProduct), texts = readTrackedText(files)) {
  const result = {};
  for (const file of [...files].sort()) {
    const found = findSends(file, texts.get(file) ?? '');
    if (found.length > 0) result[file] = found.sort();
  }
  return result;
}

export const loadBaseline = (file = BASELINE_FILE) => JSON.parse(readFileSync(file, 'utf8'));

/** The problems between what the code says and the list: new sentences, and entries whose sentence is gone. */
export function compare(found, baseline) {
  const problems = [];
  for (const file of new Set([...Object.keys(found), ...Object.keys(baseline.todo), ...Object.keys(baseline.limits)])) {
    const listed = [...(baseline.todo[file] ?? []), ...Object.keys(baseline.limits[file] ?? {})];
    for (const sentence of found[file] ?? []) {
      const at = listed.indexOf(sentence);
      if (at >= 0) listed.splice(at, 1);
      // A limit covers its sentence wherever the file repeats it.
      else if (!baseline.limits[file]?.[sentence]) problems.push(`${file}: sends the narrator out of the app, offer the action here instead: ${sentence}`);
    }
    for (const sentence of listed) problems.push(`${file}: no longer said, remove it from in-app-baseline.json: ${sentence}`);
  }
  return problems;
}

function write() {
  const { limits } = loadBaseline();
  const todo = {};
  for (const [file, sentences] of Object.entries(scan())) {
    const owed = sentences.filter((sentence) => !limits[file]?.[sentence]);
    if (owed.length > 0) todo[file] = owed;
  }
  writeFileSync(BASELINE_FILE, `${JSON.stringify({ limits, todo }, null, 2)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--write')) write();
  else {
    const problems = compare(scan(), loadBaseline());
    for (const problem of problems) console.error(problem);
    process.exitCode = problems.length > 0 ? 1 : 0;
  }
}
