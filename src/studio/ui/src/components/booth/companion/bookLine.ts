import { isolatedIfRtl } from '../../../visibleText';

/** The Companion header's second line, "which book is open" (#4099): nothing without a name. */
export const bookLine = (projectName: string | undefined): string | undefined => (projectName ? isolatedIfRtl(projectName) : undefined);
