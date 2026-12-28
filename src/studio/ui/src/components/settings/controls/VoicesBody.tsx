import { useEffect } from 'react';
import type { ManuscriptChapter } from '../../../types';
import { describeApiError } from '../../../api/errorMessage';
import { useChapters } from '../../../studio/useChapters';
import type { ChapterTrackSummary } from '../../../api/contracts/chapterTrackMap';
import { useChapterTrackState } from '../../chapterTracks/ChapterTrackState';
import { useVoiceTracks } from '../../engine/useVoiceTracks';
import { useVoiceSetup } from '../../engine/voiceLayout';
import { VoicesCard } from '../../engine/VoicesCard';
import { useSettingsHost } from '../row/SettingsHost';

const NO_TRACKS: ChapterTrackSummary[] = [];
const NO_CHAPTERS: readonly ManuscriptChapter[] = [];

/**
 * The body of "Voices": the Engine panel's Voices card (the Narrator's character and who each voice track records), on the same shared voice
 * setup, without its own card. It needs the project's tracks and chapter links, which it takes from the shared chapter-track state, as the Engine panel does. While the layout is Flat and no chapter is
 * linked to a folder of its own tracks, there are no voice tracks and the row's body is empty.
 */
export function VoicesBody() {
  const { setup } = useVoiceSetup();
  const trackState = useChapterTrackState({ items: false });
  // A Flat project with no chapter linked to a folder has no voice tracks, so the row draws nothing and reads neither the Story Bible nor the
  // chapters; the row's ? says what turns them on.
  const folders = new Set((trackState.outline?.tracks ?? NO_TRACKS).filter((track) => track.isFolder).map((track) => track.guid));
  const linkedFolder = trackState.mappings.some((mapping) => folders.has(mapping.trackGuid));
  return setup.layout === 'flat' && !linkedFolder ? null : <VoiceFolders />;
}

/** The Voices card inside the row: Voice folders always, and Flat when a chapter is linked to a folder (its children are voices there too). */
function VoiceFolders() {
  const { notify } = useSettingsHost();
  const voices = useVoiceTracks(notify);
  // The tracks are the ones every screen shares (REAPER's list now, as the Engine panel and the Booth show), so a rename made in REAPER and
  // not yet saved is seen here too; they are read again on focus and every few seconds by the shared state, which toasts a failed read.
  const trackState = useChapterTrackState({ items: false });
  const tracks = trackState.outline?.tracks ?? NO_TRACKS;
  // The chapter list is the one every page shares (the store's slot); the links are the shared state's, so they are read once for every screen.
  const { chapters, error: chaptersError } = useChapters();
  useEffect(() => {
    if (chaptersError) notify(describeApiError(chaptersError), 'error');
  }, [chaptersError, notify]);
  return (
    <VoicesCard
      tracks={tracks}
      chapters={chapters ?? NO_CHAPTERS}
      mappings={trackState.mappings}
      setup={voices.setup}
      setupAgain={voices.setupAgain}
      characters={voices.characters}
      charactersAgain={voices.charactersAgain}
      onLayout={voices.setLayout}
      onTrackCharacters={voices.setTrackCharacters}
      onNarratorCharacter={voices.setNarratorCharacter}
      onNotAVoice={voices.setNotAVoice}
      notify={notify}
      layoutInCard={false}
      bare
    />
  );
}
