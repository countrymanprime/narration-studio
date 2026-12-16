import assert from 'node:assert/strict';
import { loadBrand } from '../brand/brand.mjs';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { REAPER_FILES } from './reaper-files.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), 'verify-installable.mjs');
const executable = (name) => (process.platform === 'win32' ? `${name}.exe` : name);

// A minimal release tree: what prepare-resources.py leaves in resources/ (runtime/ next to config/ and reaper/), with one file for
// each thing verify-installable looks for. Each test removes one thing and requires the script to name it.
function healthyTree(piperFolder = 'piper') {
  const root = mkdtempSync(join(tmpdir(), 'verify-installable-'));
  const runtime = join(root, 'runtime');
  const touch = (...parts) => {
    const path = join(root, ...parts);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, 'x');
  };
  for (const name of ['manuscript-guide', 'transcript-compare', 'manuscript-teleprompter']) touch('runtime', name, executable(name));
  const internal = ['runtime', 'manuscript-guide', '_internal'];
  touch(...internal, piperFolder, 'espeak-ng-data', 'en_dict');
  touch(...internal, 'onnxruntime', 'capi', 'onnxruntime.dll');
  touch(...internal, 'cmudict', 'data', 'cmudict.dict');
  touch(...internal, 'cmudict-1.1.3.dist-info', 'METADATA');
  if (process.platform === 'win32') {
    for (const dll of ['moonshine.dll', 'onnxruntime.dll']) touch('runtime', 'manuscript-teleprompter', '_internal', 'moonshine_voice', dll);
  }
  for (const catalog of ['tts-assets.json', 'whisper-assets.json', 'spacy-assets.json', 'moonshine-assets.json', 'dictionary-assets.json', 'encoder-assets.json']) touch('config', catalog);
  for (const file of REAPER_FILES) touch('reaper', file);
  return { root, runtime, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function verify(runtime) {
  const result = spawnSync(process.execPath, [script], { env: { ...process.env, [`${loadBrand().identity.envPrefix}RUNTIME_DIR`]: runtime }, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function withTree(remove, expected, piperFolder) {
  const tree = healthyTree(piperFolder);
  try {
    if (remove) rmSync(join(tree.root, ...remove), { recursive: true, force: true });
    const { status, output } = verify(tree.runtime);
    if (expected) {
      assert.notEqual(status, 0, `a tree without ${remove.join('/')} passed`);
      assert.match(output, expected);
    } else {
      assert.equal(status, 0, output);
    }
  } finally {
    tree.cleanup();
  }
}

test('a complete release tree passes', () => withTree(null, null));

test('a missing sidecar fails and is named', () => withTree(['runtime', 'transcript-compare', executable('transcript-compare')], /transcript-compare/));

test('a frozen guide without the Piper voice runtime fails', () => withTree(['runtime', 'manuscript-guide', '_internal', 'onnxruntime'], /onnxruntime/));

test('a frozen guide without the espeak-ng data fails and names it', () =>
  withTree(['runtime', 'manuscript-guide', '_internal', 'piper', 'espeak-ng-data'], /piper\/espeak-ng-data/));

// piper-tts 1.9 moved its package from piper/ to piper_tts/ (#4300): either layout is a good freeze, and the one the environment lacks is not required.
test('a frozen guide with Piper under piper_tts (piper-tts 1.9) passes', () => withTree(null, null, 'piper_tts'));

test('a frozen guide without the espeak-ng data fails and names it, under piper_tts too', () =>
  withTree(['runtime', 'manuscript-guide', '_internal', 'piper_tts', 'espeak-ng-data'], /piper_tts\/espeak-ng-data/, 'piper_tts'));

// What piper-tts 1.9.1 gave a freeze that imported through the `piper` alias: no piper_tts, no onnxruntime, at most the alias's own folder.
test('a frozen guide with neither Piper package fails and names the one to look for', () => {
  const tree = healthyTree('piper');
  try {
    for (const name of ['piper', 'onnxruntime']) rmSync(join(tree.root, 'runtime', 'manuscript-guide', '_internal', name), { recursive: true, force: true });
    const { status, output } = verify(tree.runtime);
    assert.notEqual(status, 0);
    assert.match(output, /piper_tts, onnxruntime/);
  } finally {
    tree.cleanup();
  }
});

test('a frozen guide without the CMU dictionary data fails and names it', () =>
  withTree(['runtime', 'manuscript-guide', '_internal', 'cmudict', 'data'], /cmudict\/data/));

test('a frozen guide without the cmudict package metadata fails and names it', () =>
  withTree(['runtime', 'manuscript-guide', '_internal', 'cmudict-1.1.3.dist-info'], /cmudict-<version>\.dist-info/));

for (const name of ['gliner', 'booknlp', 'transformers', 'torch']) {
  test(`a frozen guide that carries the optional ${name} package fails and names it`, () => {
    const tree = healthyTree();
    try {
      mkdirSync(join(tree.runtime, 'manuscript-guide', '_internal', name), { recursive: true });
      const { status, output } = verify(tree.runtime);
      assert.notEqual(status, 0, `a guide freeze carrying ${name} passed`);
      assert.match(output, new RegExp(`optional download: ${name}`));
    } finally {
      tree.cleanup();
    }
  });
}

for (const [sidecar, name] of [['manuscript-guide', 'hypothesis'], ['transcript-compare', 'setuptools'], ['manuscript-teleprompter', 'fastapi'], ['transcript-compare', '_pytest']]) {
  test(`a frozen ${sidecar} that carries the development tool ${name} fails and names it`, () => {
    const tree = healthyTree();
    try {
      mkdirSync(join(tree.runtime, sidecar, '_internal', name), { recursive: true });
      const { status, output } = verify(tree.runtime);
      assert.notEqual(status, 0, `a ${sidecar} freeze carrying ${name} passed`);
      assert.match(output, new RegExp(`development tools: .*${sidecar}/${name}`));
    } finally {
      tree.cleanup();
    }
  });
}

test('a release without an approved asset catalog fails and names it', () => withTree(['config', 'spacy-assets.json'], /spacy-assets\.json/));

test('a release without the Moonshine catalog fails and names it', () => withTree(['config', 'moonshine-assets.json'], /moonshine-assets\.json/));

// Moonshine ships on Windows only (pyproject.toml), so only a Windows tree must carry its native library.
for (const dll of ['moonshine.dll', 'onnxruntime.dll']) {
  test(`a Windows teleprompter without Moonshine's ${dll} fails and names it`, { skip: process.platform !== 'win32' && 'Moonshine is Windows only' }, () =>
    withTree(['runtime', 'manuscript-teleprompter', '_internal', 'moonshine_voice', dll], new RegExp(`moonshine_voice/${dll.replace('.', '\\.')}`)));
}

test('a release without the dictionary catalog fails and names it', () => withTree(['config', 'dictionary-assets.json'], /dictionary-assets\.json/));
test('a release without the encoder catalog fails and names it', () => withTree(['config', 'encoder-assets.json'], /encoder-assets\.json/));

test('a release without the REAPER launcher fails and names it', () => withTree(['reaper', REAPER_FILES[0]], new RegExp(REAPER_FILES[0])));
