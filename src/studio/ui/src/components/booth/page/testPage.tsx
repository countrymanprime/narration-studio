// Shared by the page's tests and stories: the Booth page over the mock api, the mock DAW client of one of the mock's setups, the
// command router, the shell's journal (its leave guard) and the overlay host, at an address. As in the shell, nothing around the page
// hosts a context menu: the Booth has its own.
import { act, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { ApiProvider } from '../../../api/ApiContext';
import { createBookmarksMock } from '../../../api/bookmarksMock';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS, type DawSetupId } from '../../../fixtures/daw';
import { CommandRouter } from '../../../input/router';
import { OverlayProvider } from '../../../overlay/OverlayProvider';
import type { OverlayService } from '../../../overlay/overlayService';
import { createMockDawClient, type DawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { createJournal, type Journal } from '../../../studio/journal/createJournal';
import { StudioProvider } from '../../../studio/StudioProvider';
import type { GuideEntity, ManuscriptChapter, ManuscriptParagraph, NarrationApi, TeleprompterLocateResult } from '../../../types';
import { chaptersOf } from '../../../api/chaptersOf';

export const CHAPTERS: ManuscriptChapter[] = [
  { id: 'c1', title: 'Chapter One', index: 0, wordCount: 30, status: 'not_started', contentKind: 'narration' } as ManuscriptChapter,
  { id: 'c2', title: 'Chapter Two', index: 1, wordCount: 6, status: 'not_started', contentKind: 'narration' } as ManuscriptChapter,
];

/** A credits chapter as the host lists it: no paragraphs of its own, `isCredits`, a fixed id. */
export const creditsChapter = (kind: 'opening' | 'closing'): ManuscriptChapter =>
  ({
    id: `credits-${kind}`,
    title: kind === 'opening' ? 'Opening credits' : 'Closing credits',
    index: -2,
    wordCount: 7,
    status: 'not_started',
    contentKind: 'narration',
    isCredits: true,
    paragraphIds: [],
  }) as unknown as ManuscriptChapter;

/** The chapters with the credits of the kinds that have a template around them: opening first, closing last. */
const withCredits = (kinds: readonly ('opening' | 'closing')[], chapters: ManuscriptChapter[] = CHAPTERS): ManuscriptChapter[] => [
  ...(kinds.includes('opening') ? [creditsChapter('opening')] : []),
  ...chapters,
  ...(kinds.includes('closing') ? [creditsChapter('closing')] : []),
];

const paragraph = (id: string, chapterId: string, index: number, text: string): ManuscriptParagraph => ({
  id,
  chapterId,
  chapter: chapterId === 'c1' ? 'Chapter One' : 'Chapter Two',
  index,
  text,
  entityIds: [],
});

const PARAGRAPHS: Record<string, ManuscriptParagraph[]> = {
  c1: [
    paragraph('p1', 'c1', 0, 'The Garden was quiet. Nobody had come down since the morning.'),
    paragraph('p2', 'c1', 1, '“Off with her head,” said the Queen. “Not yet. The King is late.”'),
    paragraph('p3', 'c1', 2, 'She turned and walked away. The roses watched her go.'),
  ],
  c2: [paragraph('q1', 'c2', 0, 'A new day began in the court.')],
};

const entity = (id: string, canonical_name: string, category: string, extra: Partial<GuideEntity> = {}): GuideEntity => ({
  id,
  canonical_name,
  aliases: [],
  category,
  occurrences: [],
  occurrence_count: 1,
  pronunciation: { ipa: '', source: 'cmu', confidence: 'high' },
  description: { text: '', evidence: {} },
  personality_notes: [],
  relationships: [],
  properties: [],
  locked: false,
  review_state: 'reviewed',
  ...extra,
});

const ENTITIES: GuideEntity[] = [
  entity('e-queen', 'Queen', 'Character', {
    personality_notes: [{ text: 'Clipped and loud.', evidence: {} }],
    pronunciation: { ipa: 'kwiːn', source: 'cmu', confidence: 'high' },
  }),
  entity('e-garden', 'Garden', 'Place', { description: { text: 'The walled rose garden.', evidence: {} } }),
];

/** A locate that places the end of the recording in the second paragraph, read from the saved project. */
export const LOCATED: TeleprompterLocateResult = {
  status: 'found',
  match: {},
  track: null,
  recordedEnd: { projectTime: 12, itemGuid: 'i', takeGuid: 't', sourceFile: '', sourceStart: 0, sourceTime: 12, sourceAvailable: true, supported: true },
  tail: null,
  located: null,
  lastReading: null,
  verdict: { kind: 'daw_only', start: null, daw: { word: 14, number: 15, sentence: null, confident: true, source: 'saved' }, prompter: null, tokens: 34 },
} as unknown as TeleprompterLocateResult;

/**
 * The api the page reads: the two chapters, the Story Bible, no session running, no resume point unless `locate` is given, and a
 * bookmarks host that checks a spot against these two chapters.
 */
export function pageApi(overrides: Partial<NarrationApi> = {}): NarrationApi {
  return createMockApi({
    ...createBookmarksMock(
      Promise.resolve(),
      () => CHAPTERS,
      () => Object.values(PARAGRAPHS).flat(),
    ),
    // The credits are chapters of the list when the project has a template for them, as the host lists them.
    manuscriptChapters: async () => {
      const templates = await (overrides.creditsTemplates ?? (async () => []))();
      return chaptersOf(withCredits(templates.flatMap((item) => (item.kind === 'opening' || item.kind === 'closing' ? [item.kind] : []))));
    },
    manuscriptParagraphs: async (chapterId: string) => PARAGRAPHS[chapterId] ?? [],
    teleprompterState: async () => ({ phase: 'idle', message: '', engine: null, chapter: null, script: null, position: null }),
    // Listening starts before a take does, so a page under test has a session that starts unless a test says otherwise.
    teleprompterStart: async () => ({ status: 'started' as const }),
    // Opened at a chapter, the Booth also moves the DAW there; a page under test has a DAW that does.
    dawGoToChapter: async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }),
    dawArmBoothVoice: async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }),
    dawReleaseBoothMonitor: async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }),
    dawPlace: async () => ({ ok: true, message: '', chapterId: '', selected: 0, cursor: 0 }),
    teleprompterLocate: () => Promise.reject(new Error('no recording')),
    teleprompterDevices: async () => ({ devices: [{ name: 'USB Mic' }], error: null }),
    guideEntities: async () => ENTITIES,
    guideDialogueCues: async () => [],
    creditsTemplates: async () => [],
    readAloudReaperState: async () => ({ status: 'ready', message: '', playing: false, recording: false }),
    ...overrides,
  } as Partial<NarrationApi>);
}

export const dawFor = (setup: DawSetupId, chapterIds: readonly string[] = ['c1', 'c2', 'credits-opening', 'credits-closing']): DawClient =>
  createMockDawClient(DAW_SETUPS[setup], { chapterIds, candidateIds: [], findingIds: [] });

export const newJournal = (): Journal => createJournal({ dawName: () => 'the DAW', dawLastAction: async () => 'unknown' });

/** The page's surroundings in the app shell, at `/booth<search>`. */
export function BoothHost({
  api,
  daw,
  journal,
  overlay,
  search = '?chapter=c1',
  children,
}: {
  api: NarrationApi;
  daw: DawClient;
  journal: Journal;
  overlay: OverlayService;
  search?: string;
  children: ReactNode;
}) {
  return (
    <MemoryRouter initialEntries={[{ pathname: '/booth', search }]}>
      <ApiProvider api={api}>
        <PortOverrides clients={{ daw }}>
          <CommandRouter>
            <StudioProvider journal={journal}>
              <OverlayProvider service={overlay}>
                <main className="h-full">{children}</main>
              </OverlayProvider>
            </StudioProvider>
          </CommandRouter>
        </PortOverrides>
      </ApiProvider>
    </MemoryRouter>
  );
}

/** A press made `agoMs` before a busy page handles it (#5196): a click on `target`, or a key. */
export const latePress = (agoMs: number, target: Element, code?: string) => {
  const event = code
    ? new KeyboardEvent('keydown', { code, key: code === 'Space' ? ' ' : code.slice(-1).toLowerCase(), bubbles: true, cancelable: true })
    : new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'timeStamp', { value: performance.now() - agoMs });
  return act(async () => void fireEvent(target, event));
};
