import type { DeliveryProfile } from '../../types';
import { isolatedIfRtl } from '../../visibleText';

/**
 * Why the files are judged by a profile the narrator did not choose, from the host's notice (delivery_profiles.go) and the profile it uses instead: the
 * chosen one is `gone`, or it could not be read (`unreadable`, which reading again can put right, and which the host also calls gone). Master & QC and
 * Delivery say `sentence`. Undefined for any other notice.
 */
export function profileStandIn(notice: string | undefined, inUse: DeliveryProfile | undefined): { cause: 'gone' | 'unreadable'; sentence: string } | undefined {
  if (!notice || !inUse) return undefined;
  const used = `so ${isolatedIfRtl(inUse.builtIn ? inUse.platform : inUse.name)} is used.`;
  if (/custom delivery profiles could not be read/i.test(notice))
    return { cause: 'unreadable', sentence: `Your custom delivery profiles could not be read, ${used}` };
  if (/project manifest could not be read/i.test(notice))
    return { cause: 'unreadable', sentence: `This project’s delivery profile could not be read, ${used}` };
  if (/no longer there/i.test(notice)) return { cause: 'gone', sentence: `This project’s delivery profile is no longer there, ${used}` };
  return undefined;
}
