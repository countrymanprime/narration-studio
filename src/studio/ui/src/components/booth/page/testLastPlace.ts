import { saveSharedChapter } from '../../../sharedChapter';
import { saveLastPlace, type LastPlace } from './lastPlace';

/** For tests: leaves the narrator where a Booth visit would have: the chapter as the project's last, and the place in it. The page itself keeps only the place (`saveLastPlace`). */
export function seedLastPlace(projectFolder: string, place: LastPlace): void {
  saveSharedChapter(projectFolder, place.chapterId, true);
  saveLastPlace(projectFolder, place);
}
