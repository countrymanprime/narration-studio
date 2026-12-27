import { describe, expect, it } from 'vitest';
import { acx } from '../masterqc/page/testPage';
import { profileStandIn } from './profileStandIn';

const GONE = 'The delivery profile this project chose is no longer there, so it is judged against the Global default.';

describe('profileStandIn: why another profile judges the files (delivery_profiles.go)', () => {
  it.each([
    [GONE, 'gone', 'This project’s delivery profile is no longer there, so ACX is used.'],
    // The host says both when the file of custom profiles is damaged: the profile may still be in it.
    [`Your custom delivery profiles could not be read (damaged). ${GONE}`, 'unreadable', 'Your custom delivery profiles could not be read, so ACX is used.'],
    [
      'The project manifest could not be read, so the Global default profile judges it: damaged.',
      'unreadable',
      'This project’s delivery profile could not be read, so ACX is used.',
    ],
  ])('%s', (notice, cause, sentence) => {
    expect(profileStandIn(notice, acx)).toEqual({ cause, sentence });
  });

  it('names a custom profile by its own name, and says nothing for another notice or none', () => {
    expect(profileStandIn(GONE, { ...acx, builtIn: false, name: 'My house' })?.sentence).toContain('so My house is used.');
    expect(profileStandIn('Your old Global delivery limits could not be moved into a profile: denied.', acx)).toBeUndefined();
    // The project's own choice still judges: only the old limits' move failed, on the profiles file.
    expect(
      profileStandIn('Your old Global delivery limits could not be moved into a profile: your delivery profiles file could not be read.', acx),
    ).toBeUndefined();
    expect(profileStandIn(undefined, acx)).toBeUndefined();
  });
});
