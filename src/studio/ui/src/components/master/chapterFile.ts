// The one rule that pairs a chapter with its measured file, for Delivery's "Before you build" rows, Pipeline, Master & QC's rows and its Text column:
// a file belongs to a chapter when its name carries the chapter's title as whole words ("The Queen's Croquet-Ground.wav"), else the chapter number
// as the only number in the name ("Chapter 04.wav" is the chapter at `index` 3: the index counts from 0, the number from 1). When several
// chapters fit, the longest title wins ("Chapter 10.wav" is Chapter 10's, not Chapter 1's); when two fit equally well the file is nobody's.
import type { ManuscriptChapter, MeasureFileResult } from '../../types';

type Titled = Pick<ManuscriptChapter, 'title' | 'index'>;

const WORD = /[\p{L}\p{N}]/u;
const stem = (name: string): string => name.replace(/\.[^.]+$/, '').toLowerCase();

/** Where a title may begin and where it may end in `name`: a non-letter, non-digit (or an end of the name) on the outer side, so "chapter 1" is not in "chapter 10". */
function wordEdges(name: string): { starts: number[]; ends: number[] } {
  const starts: number[] = [];
  const ends: number[] = [];
  for (let at = 0; at <= name.length; at += 1) {
    if (at < name.length && (at === 0 || !WORD.test(name[at - 1]!))) starts.push(at);
    if (at > 0 && (at === name.length || !WORD.test(name[at]!))) ends.push(at);
  }
  return { starts, ends };
}

/** A chapter list looked up by title and by number: a file's chapter is found from its name, without comparing the name to every title. */
type ChapterIndex = { titled: Map<string, Titled[]>; lengths: Set<number>; numbered: Map<number, Titled[]> };

const indexes = new WeakMap<readonly Titled[], ChapterIndex>();

function add<K>(map: Map<K, Titled[]>, key: K, chapter: Titled): void {
  const held = map.get(key);
  if (held) held.push(chapter);
  else map.set(key, [chapter]);
}

function indexOf(chapters: readonly Titled[]): ChapterIndex {
  let index = indexes.get(chapters);
  if (index) return index;
  index = { titled: new Map(), lengths: new Set(), numbered: new Map() };
  for (const chapter of chapters) {
    const title = chapter.title.trim().toLowerCase();
    if (title) {
      add(index.titled, title, chapter);
      index.lengths.add(title.length);
    }
    add(index.numbered, chapter.index + 1, chapter);
  }
  indexes.set(chapters, index);
  return index;
}

/** The only one of `found`, or nobody when there are none or two that fit equally well. */
const only = (found: readonly Titled[]): Titled | undefined => (found.length === 1 ? found[0] : undefined);

function pick(file: Pick<MeasureFileResult, 'name'>, chapters: readonly Titled[]): Titled | undefined {
  const name = stem(file.name);
  const { titled, lengths, numbered } = indexOf(chapters);
  const { starts, ends } = wordEdges(name);
  // The longest titles the name carries, each once however often it appears.
  let longest = 0;
  const titles = new Set<string>();
  for (const start of starts) {
    for (const end of ends) {
      const length = end - start;
      // Only a span as long as some title is cut out of the name: a name full of punctuation has thousands of spans.
      if (length < longest || !lengths.has(length)) continue;
      const title = name.slice(start, end);
      if (!titled.has(title)) continue;
      if (length > longest) {
        longest = length;
        titles.clear();
      }
      titles.add(title);
    }
  }
  if (titles.size > 0) return only([...titles].flatMap((title) => titled.get(title)!));
  const digits = name.match(/\d+/g);
  return digits?.length === 1 ? only(numbered.get(Number(digits[0])) ?? []) : undefined;
}

// Rows ask once per chapter, so the answer for a file is kept per chapter list, and each chapter's file per list of files: the pairing stays
// one pass over the files and one over the chapters, not one per row (#3928). Both lists are read models: a change is a new array.
const owners = new WeakMap<readonly Titled[], WeakMap<object, Titled | undefined>>();
const assigned = new WeakMap<readonly Titled[], WeakMap<readonly object[], Map<Titled, object>>>();

/** The one chapter a file belongs to, if any: the longest whole-word title in its name, else the chapter its number names; a tie is no chapter. */
export function chapterForFile<C extends Titled>(file: Pick<MeasureFileResult, 'name'>, chapters: readonly C[]): C | undefined {
  let byFile = owners.get(chapters);
  if (!byFile) owners.set(chapters, (byFile = new WeakMap()));
  if (byFile.has(file)) return byFile.get(file) as C | undefined;
  const chapter = pick(file, chapters);
  byFile.set(file, chapter);
  return chapter as C | undefined;
}

/** The file that belongs to a chapter, if any: the first file whose one chapter, among `chapters`, is this one. */
export function fileOf<F extends Pick<MeasureFileResult, 'name'>>(chapter: Titled, files: readonly F[], chapters: readonly Titled[]): F | undefined {
  let byFiles = assigned.get(chapters);
  if (!byFiles) assigned.set(chapters, (byFiles = new WeakMap()));
  let byChapter = byFiles.get(files);
  if (!byChapter) {
    byFiles.set(files, (byChapter = new Map()));
    for (const file of files) {
      const owner = chapterForFile(file, chapters);
      if (owner && !byChapter.has(owner)) byChapter.set(owner, file);
    }
  }
  return byChapter.get(chapter) as F | undefined;
}
