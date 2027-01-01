import assert from 'node:assert/strict';
import test from 'node:test';

import { compare, findSends, isProduct, loadBaseline, scan } from './in-app.mjs';

test('no new sentence sends the narrator out of the app, and the list holds no sentence that is gone', () => {
  assert.deepEqual(compare(scan(), loadBaseline()), []);
});

test('a sentence that sends the narrator away is found, in a string and in JSX text', () => {
  const sends = [
    'Restart REAPER, then try again.',
    'REAPER is not connected. To choose a take, open REAPER.',
    'Save the project in REAPER and run the check again.',
    '%s did not confirm it. Look in %[1]s, and use Edit > Undo there.',
    'The DAW could not arm this voice. Arm it in the DAW yourself.',
    'The cut could not be saved: undo it there.',
    'Undo it in ${dawName}.',
    'Import the script from this app’s REAPER folder again.',
    'Import it again from this app’s %s folder.',
    'Restart %s, then try again.',
    'Restart ${dawName}, then try again.',
    'The change stays. Save it in %[2]s.',
    'Reaper is linked · start it in the DAW',
    'Save the REAPER project and import a manuscript first.',
    'Close Audacity and try again.',
    'Install Audacity 3 or later.',
    'To use it, switch REAPER to the linked file.',
    'Nothing is rendered: you press Render in REAPER yourself.',
    'Do it there: do that in REAPER.',
    'It is one undo step: Undo there brings them back.',
    'Check that REAPER is open, then try again.',
  ];
  for (const sentence of sends) assert.deepEqual(findSends('a.go', `x := "${sentence}"`), [sentence], sentence);
  assert.deepEqual(findSends('a.tsx', '<p>Press Render in REAPER to create them.</p>'), ['Press Render in REAPER to create them.']);
  assert.deepEqual(findSends('a.tsx', '        Save the project in REAPER to check it.'), ['Save the project in REAPER to check it.']);
  assert.deepEqual(findSends('a.tsx', '<p>Undo it in {dawName}.</p>'), ['Undo it in DAWNAME.']);
  assert.equal(findSends('a.tsx', '          It is one undo step in {dawName}. Undo it in {dawName}; the figures are measured again afterwards.').length, 1);
  assert.equal(findSends('a.tsx', "        Undo it in {dawName}: {cuts === 1 ? 'one undo step' : `${cuts} undo steps, one per cut`}. The figures are measured again afterwards.").length, 1);
  assert.equal(findSends('a.tsx', '              Save your REAPER project into the folder (File &rsquo; Save), then check again.').length, 1);
  assert.deepEqual(findSends('a.tsx', '        Undo it in {dawName}: {steps} steps, one per item&apos;s cut.'), ['Undo it in DAWNAME: … steps, one per item’s cut.']);
});

test('a sentence that only says where something is, and a comment, are left alone', () => {
  for (const sentence of ['Recorded in REAPER at 3:00.', 'REAPER is already recording.', 'Saving the project here.']) {
    assert.deepEqual(findSends('a.go', `x := "${sentence}"`), [], sentence);
  }
  assert.deepEqual(findSends('a.go', '// "Restart REAPER" is what this used to say'), []);
});

test('a new sentence fails, a gone one fails, and a limit covers each repeat of its sentence', () => {
  const baseline = { limits: { 'b.go': { 'Restart REAPER now.': 'why' } }, todo: { 'a.go': ['Open REAPER now.'] } };
  assert.deepEqual(compare({ 'a.go': ['Open REAPER now.'], 'b.go': ['Restart REAPER now.', 'Restart REAPER now.'] }, baseline), []);
  assert.equal(compare({ 'a.go': ['Open REAPER now.', 'Open REAPER now.'], 'b.go': ['Restart REAPER now.'] }, baseline).length, 1);
  assert.match(compare({}, baseline)[0], /no longer said/);
});

test('tests, mocks and fixtures are not product sentences', () => {
  assert.ok(isProduct('src/studio/ui/src/components/booth/SetupChip.tsx'));
  for (const file of ['src/studio/desktop/a_test.go', 'src/studio/ui/src/api/dawMock.ts', 'src/studio/ui/src/api/mockApi.ts', 'docs/a.md']) {
    assert.equal(isProduct(file), false, file);
  }
});
