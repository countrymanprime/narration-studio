// A measured file's verdict and why (mock 05's "PASS / FAIL" column and
// "Why it fails"). The verdict reads only the host's own judgement of the file (MeasureFileResult.rules): a file fails
// when any rule is not met; it has no verdict when a value it should have could not be measured (a silent render) or nothing was
// judged at all; it passes otherwise. A rule the app does not check is never counted as met; the row says how many are left.
import type { DeliveryProfile, DeliveryRule, DeliveryRuleResult, MeasureFileResult } from '../../types';
import { formatBound, formatRuleValue } from './deliveryProfile';

export type FileVerdict = 'pass' | 'fail' | 'none';

export function fileVerdict(file: MeasureFileResult): FileVerdict {
  if (file.status !== 'measured') return 'none';
  if (file.rules.some((result) => result.status === 'not_met')) return 'fail';
  if (file.rules.some((result) => result.status === 'not_measurable')) return 'none';
  return file.rules.some((result) => result.status === 'met') ? 'pass' : 'none';
}

/** How many of a file's rules the app did not judge for it (not checked by the app, or not measurable): left to the narrator. */
export const leftToCheck = (file: MeasureFileResult): number =>
  file.rules.filter((result) => result.status === 'not_checked' || result.status === 'not_measurable').length;

/** A rule's value with its unit, as a sentence writes it: "−57.8 dBFS", "48 kHz", "2:04:10". */
function valueWithUnit(rule: Pick<DeliveryRule, 'metric' | 'unit'>, value: number): string {
  const text = formatRuleValue(rule, value);
  return rule.unit && rule.metric !== 'duration_seconds' && rule.metric !== 'sample_rate' ? `${text} ${rule.unit}` : text;
}

/** The app's own stage that can put a missed rule right, so the narrator knows where to go (#3792). */
type FixOwner = 'Mastering' | 'Recording' | 'Editing' | 'Render';
export type Fix = { owner: FixOwner; text: string };

const fix = (owner: FixOwner, text: string): Fix => ({ owner, text });

/**
 * What the narrator can do about a missed rule, by what it measures. Only the built-in chain's own reach is promised: it sets RMS
 * and holds peaks (internal/mastering), and it never lowers a noise floor or changes a format, so those say where to fix
 * them instead. `sample` is the retail sample, which is made longer or shorter by choosing another passage, never by splitting.
 */
export function suggestedFix(rule: DeliveryRule, result: DeliveryRuleResult, sample = false): Fix | undefined {
  const where = rule.metric.startsWith('head_') ? 'start' : 'end';
  switch (rule.metric) {
    case 'rms_dbfs':
      return fix('Mastering', 'Master it to spec, which brings RMS into range, then re-check.');
    case 'sample_peak_dbfs':
    case 'true_peak_dbtp':
      return fix('Mastering', 'Master it to spec, which holds the peaks under the limit, then re-check.');
    case 'noise_floor_dbfs':
      return fix('Recording', 'Mastering does not lower it. Reduce the noise in your DAW, or record it again in a quieter room, then render and re-check.');
    case 'sample_rate':
      return fix(
        'Render',
        rule.oneOf.length > 0
          ? `Render it again at ${formatRuleValue(rule, rule.oneOf[0])}, then re-check.`
          : 'Render it again at the required sample rate, then re-check.',
      );
    case 'duration_seconds':
      if (sample) return fix('Editing', `Choose a ${result.violation === 'above_max' ? 'shorter' : 'longer'} passage for the sample, then re-check.`);
      return result.violation === 'above_max' ? fix('Editing', 'Split it into shorter files at a section break, then re-check each.') : undefined;
    case 'head_room_tone_seconds':
    case 'tail_room_tone_seconds':
      return fix(
        'Editing',
        result.violation === 'below_min' ? `Add room tone at the ${where}, then re-check.` : `Trim the silence at the ${where}, then re-check.`,
      );
    case 'channels':
      return fix('Render', 'Render every file with the same channels (mono, as a rule), then re-check.');
    // Only WAV files are measured for Master & QC, so no "re-check" here: an MP3's rule is answered for other callers. The host fails every variable bit rate file.
    case 'mp3_format':
      return fix('Render', `Encode it again as a constant bit rate MP3${rule.min === null ? '' : ` at ${rule.min} ${rule.unit} or higher`}.`);
  }
  return undefined;
}

/** Every rule a file did not meet, each as "noise floor −57.8 dBFS (limit ≤ −60 dBFS)": the value and the limit in the same breath. */
export function missesWithLimit(file: MeasureFileResult, profile: DeliveryProfile): string[] {
  return file.rules.flatMap((result) => {
    if (result.status !== 'not_met') return [];
    const rule = profile.rules.find((candidate) => candidate.id === result.ruleId);
    if (!rule) return [];
    const value = result.value !== null ? ` ${valueWithUnit(rule, result.value)}` : '';
    const bound = formatBound(rule);
    return [`${rule.label.toLowerCase()}${value}${bound ? ` (limit ${bound})` : ''}`];
  });
}
