import { fromState, type OverlayCase } from '../helpers/overlayGuardFor';

// Settings' overlays are dialogs, and the colour swatches of an entry type, that the catalog already reaches (tests/visual/drivers/settings.ts).
export const settingsCases: OverlayCase[] = [
  fromState('settings', 'marks-dialog'),
  fromState('settings', 'project-type-colour', 'popover'),
  fromState('settings', 'delivery-profile-editor'),
  fromState('settings', 'diagnostics-preview'),
  fromState('settings', 'about-download-confirm'),
  fromState('settings', 'about-download-progress'),
  fromState('settings', 'about-install-confirm'),
  fromState('settings', 'speech-costly-confirm'),
  fromState('settings', 'models-remove-confirm'),
  fromState('settings', 'project-data-confirm'),
  fromState('settings', 'speech-rules-navigate-away-confirm'),
  fromState('settings', 'key-navigate-away-confirm'),
  fromState('settings', 'credits-navigate-away-confirm'),
  fromState('settings', 'credits-delete-confirm'),
  fromState('settings', 'help-open'),
];
