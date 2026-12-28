import { useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useApi } from '../../../api/ApiContext';
import type { TeleprompterState } from '../../../api/contracts/teleprompter';
import type { CreditsRenderResult, GuideEntity, GuideType, ManuscriptChapter, ManuscriptNote } from '../../../types';
import type { BoothSource } from '../page/useBoothData';
import { boothQuery, readBoothQuery } from '../page/boothQuery';
import { creditsKindOf } from '../page/useBoothData';
import { loadLastPlace, type LastPlace } from '../page/lastPlace';
import { openingChapter, readWithinCap } from '../openingChapter';
import { useFollowDawOnOpen } from '../page/useDawFollow';
import { isCreditsChapter, isNarrationChapter } from '../../../chapterKinds';
import { CompanionSkeleton } from './CompanionSkeleton';
import { CompanionHost } from './CompanionHost';
import { addressPath } from '../../../navigation/address';
import { useReadChapters } from '../../../studio/useChapters';

const NO_ENTITIES: GuideEntity[] = [];
const NO_NOTES: ManuscriptNote[] = [];
const NO_TYPES: GuideType[] = [];

type Props = {
  /** Opens Settings > Credits, where a token with no value is filled in. */
  onFixCredits?: (anchor: 'narrator' | 'credits') => void;
  /** The open project's folder: keys the project's last chapter and the Booth's place in it (`loadLastPlace`). */
  projectFolder?: string;
  /** The open book's name, shown under the header's title. */
  projectName?: string;
};

/**
 * The Companion's route (`/companion?chapter=<id>`; the credits are chapters, and `?credits=opening` is the old spelling of `?chapter=credits-opening`): the chapter rule of the old Booth page without its
 * picker. With none in the address the chapter is `openingChapter`'s, the same order as the Booth's (a running session, the Booth's remembered chapter, the DAW's, the last read, the first with text); an unknown
 * chapter sends the narrator to `/booth`.
 */
export function CompanionPage({ onFixCredits, projectFolder = '', projectName }: Props) {
  const api = useApi();
  const readChapters = useReadChapters();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [chapters, setChapters] = useState<ManuscriptChapter[]>();
  const [entities, setEntities] = useState<GuideEntity[]>(NO_ENTITIES);
  const [types, setTypes] = useState<GuideType[]>(NO_TYPES);
  const [notes, setNotes] = useState<ManuscriptNote[]>(NO_NOTES);
  // What `openingChapter` needs besides the chapters and the address, read with them: the reading session, the Booth's remembered place, the last-read chapter.
  const [host, setHost] = useState<TeleprompterState>();
  const [kept, setKept] = useState<LastPlace | null>(null);
  const [lastRead, setLastRead] = useState<string>();
  const [credits, setCredits] = useState<CreditsRenderResult>();
  // The credits chapter read last, with text or without, so empty credits are not waited for for ever.
  const [creditsReadOf, setCreditsReadOf] = useState<string>();

  useEffect(() => {
    let live = true;
    const lastReadRead = readWithinCap(api.readerState().then((state) => state.activeChapter));
    const sessionRead = readWithinCap(api.teleprompterState());
    void Promise.all([
      readChapters(),
      lastReadRead.result,
      sessionRead.result,
      api.guideEntities().catch(() => NO_ENTITIES),
      api.guideTypes().catch(() => NO_TYPES),
      api.noteList().catch(() => NO_NOTES),
    ])
      .then(([all, reader, host, nextEntities, nextTypes, nextNotes]) => {
        if (!live) return;
        const narration = all.filter(isNarrationChapter);
        setChapters(narration);
        setEntities(nextEntities);
        setTypes(nextTypes);
        setNotes(nextNotes);
        setHost(host);
        setKept(projectFolder ? loadLastPlace(projectFolder) : null);
        setLastRead(reader);
      })
      .catch(() => live && setChapters([]));
    return () => {
      live = false;
      lastReadRead.cancel();
      sessionRead.cancel();
    };
  }, [api, readChapters, projectFolder]);

  const asked = readBoothQuery(params)?.chapter;
  const chapterIds = useMemo(() => chapters?.map((item) => item.id), [chapters]);
  // The one order for the chapter to open on, the Booth's too (`openingChapter`). Where it reaches the DAW the DAW is asked once, and nothing is drawn until it answers.
  const opening = openingChapter({ asked: asked ?? null, host, kept, chapters, lastRead, daw: 'unasked' });
  const followingDaw = useFollowDawOnOpen({
    enabled: opening === 'ask-daw',
    chapterIds,
    onChapter: (chapterId) => setParams(new URLSearchParams(boothQuery({ chapter: chapterId }).slice(1)), { replace: true }),
  });
  const chosen = openingChapter({ asked: asked ?? null, host, kept, chapters, lastRead, daw: 'none' }).chapterId;
  const chapter = chapters?.find((item) => item.id === chosen);
  // A credits chapter has no paragraphs; it reads the credits' rendered text.
  const creditsKind = chapter && isCreditsChapter(chapter) ? creditsKindOf(chapter) : undefined;
  const chapterNotes = useMemo(
    () => (chapter ? notes.filter((item) => item.chapterId === chapter.id || (!item.chapterId && item.chapter === chapter.title)) : NO_NOTES),
    [notes, chapter],
  );

  useEffect(() => {
    if (!creditsKind) return;
    let live = true;
    void (async () => {
      const templates = await api.creditsTemplates().catch(() => []);
      const template = templates.find((item) => item.kind === creditsKind);
      const preview = template ? await api.creditsPreview(template.body).catch(() => undefined) : undefined;
      if (!live) return;
      setCredits(preview && preview.words > 0 ? preview : undefined);
      setCreditsReadOf(creditsKind);
    })();
    return () => {
      live = false;
    };
  }, [api, creditsKind]);

  if (!chapters) return <CompanionSkeleton projectName={projectName} />;
  if (followingDaw) return <CompanionSkeleton projectName={projectName} status="Opening your chapter…" />;
  // A chapter the book does not list (a credits file with no template included) goes to the Booth with its id, which says so in its own panel.
  if (!chapter) return <Navigate to={asked ? addressPath({ page: 'booth', target: { chapter: asked } }) : '/booth'} replace />;
  const source: BoothSource | undefined = creditsKind
    ? credits && { kind: 'credits', credits: creditsKind, chapter, preview: credits }
    : { kind: 'chapter', chapter };
  // The credits asked for are still being read, or have no text: the Booth says so for them.
  if (!source)
    return creditsReadOf === creditsKind ? (
      <Navigate to={addressPath({ page: 'booth', target: { chapter: chapter.id } })} replace />
    ) : (
      <CompanionSkeleton projectName={projectName} />
    );
  const toBooth = () => navigate(addressPath({ page: 'booth', target: { chapter: chapter.id } }));
  return (
    <div className="flex size-full flex-col">
      <CompanionHost
        key={chapter.id}
        source={source}
        projectName={projectName}
        entities={source.kind === 'chapter' ? entities : undefined}
        types={source.kind === 'chapter' ? types : undefined}
        notes={source.kind === 'chapter' ? chapterNotes : undefined}
        onFullApp={toBooth}
        onFixCredits={onFixCredits}
      />
    </div>
  );
}
