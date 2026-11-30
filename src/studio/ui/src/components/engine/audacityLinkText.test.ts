// One judgment of an Audacity link: the header chip, the Booth's setup chip, the panel's badge and the card's title all derive from `audacityChipStatus`, so
// no state of the link reads differently on two screens.
import { describe, expect, it } from 'vitest';
import type { AudacityLink, AudacityLinkState, AudacityOpenProject } from '../../api/contracts/daw';
import { createMockApi } from '../../api/mockApi';
import { audacityChipStatus, audacityTitle, audacityTone } from './audacityLinkText';

const STATES: AudacityLinkState[] = [
  'unsupported',
  'not_installed',
  'not_running',
  'module_off',
  'needs_restart',
  'audacity4',
  'dialog',
  'no_project',
  'answering',
];
const OPEN: AudacityOpenProject[] = ['unknown', 'linked', 'other', 'unlabelled'];

describe('audacityChipStatus, audacityTitle and audacityTone agree', async () => {
  const base = await createMockApi().audacityLink();
  const cases = STATES.flatMap((state) =>
    OPEN.flatMap((openProject) => [true, false].map((linked) => ({ ...base, state, openProject, linked }) as AudacityLink)),
  );

  it.each(cases.map((link) => [`${link.state} / ${link.openProject} / linked ${link.linked}`, link] as const))('%s', (_name, link) => {
    const status = audacityChipStatus(link);
    if (link.state !== 'answering') {
      expect(status).toBe('not_running');
      return;
    }
    // Answering: the panel's badge and title say what the chip says.
    expect(audacityTone(link)).toBe(status === 'linked' ? 'success' : status === 'wrong_project' ? 'warning' : 'neutral');
    expect(audacityTitle(link)).toBe(
      status === 'linked' ? 'Audacity linked' : status === 'wrong_project' ? 'A different project is open' : 'Audacity answering',
    );
  });

  it('an open project that is not known to be the linked one is offered to be linked, not called another project', () => {
    for (const openProject of ['unknown', 'unlabelled'] as const)
      expect(audacityChipStatus({ ...base, state: 'answering', linked: true, openProject })).toBe('not_linked');
    expect(audacityChipStatus({ ...base, state: 'answering', linked: true, openProject: 'other' })).toBe('wrong_project');
    expect(audacityChipStatus({ ...base, state: 'answering', linked: false, openProject: 'other' })).toBe('not_linked');
  });
});
