import { useEffect, useMemo, useRef, useState } from 'react';
import { confirmDiscard } from '../../studio/drafts/confirmDiscard';
import type { DeliveryProfile, DeliveryProfileEdit, DeliveryRule } from '../../types';
import { Button } from '../primitives/Button';
import { Checkbox } from '../primitives/Checkbox';
import { Dialog } from '../primitives/Dialog';
import { Field } from '../primitives/Field';
import { NumberInput } from '../primitives/NumberInput';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../primitives/Table';
import { deliveryProfileTitle, formatBound } from '../master/deliveryProfile';
import { Mark } from '../master/RuleBadges';
import { hasVisibleText } from '../../visibleText';

const MUTED = { color: 'var(--text-muted)' };

/** A length is edited in minutes; every other bound in the rule's own unit. */
const toShown = (rule: DeliveryRule, value: number | null) =>
  value === null ? '' : String(rule.metric === 'duration_seconds' ? Number((value / 60).toFixed(4)) : value);
const shownUnit = (rule: DeliveryRule) => (rule.metric === 'duration_seconds' ? 'min' : rule.unit);
/** The number typed, or undefined for an empty box or text that is not a number. */
const typedNumber = (text: string): number | undefined => (text.trim() === '' || !Number.isFinite(Number(text)) ? undefined : Number(text));
const fromShown = (rule: DeliveryRule, text: string): number | null | undefined => {
  const value = typedNumber(text);
  if (value === undefined) return undefined;
  return rule.metric === 'duration_seconds' ? value * 60 : value;
};

type Draft = { off: boolean; min: string; max: string };

const adjustable = (rule: DeliveryRule) =>
  rule.scope === 'file' && rule.checkedBy !== 'listen' && (rule.min !== null || rule.max !== null) && rule.oneOf.length === 0;

/**
 * Edit a custom delivery profile its name, each file rule on or off, and the
 * numbers of a rule that has a range, beside the built-in it is based on. A copy cannot add a kind of rule the app does not check,
 * and a rule with a fixed value (the sample rate, the MP3 format, the channels) can only be turned off; the book rules are kept
 * as they are. Saving makes the next revision, and every project using the profile is judged again without measuring.
 */
export function DeliveryProfileEditor({
  profile,
  base,
  pending,
  error,
  onCancel,
  onSave,
}: {
  profile: DeliveryProfile;
  /** The built-in the profile is based on, whose numbers are shown beside each rule; absent for a profile moved from old limits with no base. */
  base?: DeliveryProfile;
  pending: boolean;
  error?: string;
  onCancel: () => void;
  /** False when the save was not sent (one for this profile is still out): what was typed is then not a sent text. */
  onSave: (edit: DeliveryProfileEdit) => boolean | void;
}) {
  const [name, setName] = useState(profile.name);
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(profile.rules.map((rule) => [rule.id, { off: rule.off ?? false, min: toShown(rule, rule.min), max: toShown(rule, rule.max) }])),
  );
  // Text and numbers changed from what the profile holds: Escape and the close button would drop them, so they ask first. The button that says it discards does not (#3400).
  const [initial, setInitial] = useState({ name: profile.name, drafts: JSON.stringify(drafts) });
  const typed = name !== initial.name || JSON.stringify(drafts) !== initial.drafts;
  // What was sent by the last Save. When the profile comes back as saved (the same profile, a new revision), the editor closes if nothing was typed since, and otherwise stays open
  // on what is there as an edit still to save against what was sent (#3461 round 7 BR1).
  const sent = useRef<{ name: string; drafts: string } | null>(null);
  const seen = useRef(profile);
  useEffect(() => {
    if (profile === seen.current) return;
    seen.current = profile;
    const snapshot = sent.current;
    if (!snapshot) return;
    if (name === snapshot.name && JSON.stringify(drafts) === snapshot.drafts) onCancel();
    else setInitial(snapshot);
  }, [profile, name, drafts, onCancel]);
  // While a save is out every way out is off (the Discard button too): a Discard answered then would drop an editor whose save has already gone (#3461 round 6 B3).
  const leave = async () => {
    if (pending) return;
    if (typed && !(await confirmDiscard('your profile edit'))) return;
    onCancel();
  };
  // A refused save says why at the bottom of the scrolling dialog, so it is brought into view.
  const refusal = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error && !pending) refusal.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error, pending]);
  const fileRules = profile.rules.filter((rule) => rule.scope === 'file');
  const baseRule = (id: string) => base?.rules.find((rule) => rule.id === id);
  const platform = base?.platform ?? 'Base';

  const problems = useMemo(() => {
    const out: Record<string, string> = {};
    for (const rule of fileRules.filter(adjustable)) {
      const draft = drafts[rule.id];
      const min = rule.min === null ? null : fromShown(rule, draft.min);
      const max = rule.max === null ? null : fromShown(rule, draft.max);
      if (min === undefined || max === undefined) out[rule.id] = `${rule.label}: enter a number`;
      else if (min !== null && max !== null && min > max) out[rule.id] = `${rule.label}: the lowest is above the highest`;
    }
    return out;
  }, [drafts, fileRules]);
  const nameProblem = !hasVisibleText(name) ? 'Give the profile a name.' : name.trim().length > 80 ? 'A name is at most 80 characters.' : undefined;
  const invalid = nameProblem !== undefined || Object.keys(problems).length > 0;

  const update = (id: string, change: Partial<Draft>) => setDrafts((current) => ({ ...current, [id]: { ...current[id], ...change } }));
  const save = () => {
    if (invalid || pending) return;
    const snapshot = { name, drafts: JSON.stringify(drafts) };
    // Recorded only when the save really went: a Save the panel refused sent nothing, and the late answer of the one before is not about this text (#3461 round 10 P1).
    const accepted = onSave({
      id: profile.id,
      name: name.trim(),
      rules: profile.rules.map((rule) => {
        const draft = drafts[rule.id];
        const bound = (text: string, original: number | null) => (original === null || !adjustable(rule) ? original : (fromShown(rule, text) ?? original));
        return { id: rule.id, off: draft.off, min: bound(draft.min, rule.min), max: bound(draft.max, rule.max) };
      }),
    });
    if (accepted !== false) sent.current = snapshot;
  };
  const changed = (rule: DeliveryRule) => {
    const original = baseRule(rule.id);
    if (!original || !adjustable(rule)) return false;
    const draft = drafts[rule.id];
    return (original.min !== null && fromShown(rule, draft.min) !== original.min) || (original.max !== null && fromShown(rule, draft.max) !== original.max);
  };

  return (
    <Dialog
      dismissOnOutsidePress={false}
      title="Edit profile"
      size="wide"
      onClose={() => void leave()}
      description={`${base ? `Based on ${deliveryProfileTitle(base)}. ` : ''}Saving makes revision ${profile.revision + 1}; projects using it are judged again without measuring.`}
      actions={
        <>
          {/* A button that drops typed text says so; with nothing changed it only closes (#3400). */}
          <Button variant="secondary" disabled={pending} onClick={onCancel}>
            {typed ? 'Discard changes' : 'Close'}
          </Button>
          <Button onClick={save} disabled={invalid} pending={pending}>
            Save profile
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="max-w-md">
          <Field label="Name" value={name} onChange={setName} onEnter={save} error={nameProblem} />
        </div>
        {/* tabIndex: the table scrolls sideways in a narrow window, and a scrolling region must be reachable by keyboard. */}
        <div
          tabIndex={0}
          className="overflow-x-auto focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none focus-visible:ring-inset"
        >
          {/* Every cell in a row is centred on the row, so a rule's name, its limits and the platform's value share a line (alignment audit XSE1-8). */}
          <Table label="Rules of this profile">
            <TableHead sticky>
              <TableRow>
                <TableHeader>On</TableHeader>
                <TableHeader>Rule</TableHeader>
                <TableHeader>Lowest</TableHeader>
                <TableHeader>Highest</TableHeader>
                <TableHeader>{platform}</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {fileRules.map((rule) => {
                const draft = drafts[rule.id];
                const original = baseRule(rule.id);
                return (
                  <TableRow key={rule.id}>
                    <TableCell>
                      <Checkbox checked={!draft.off} onChange={(on) => update(rule.id, { off: !on })}>
                        <span className="sr-only">{`${rule.label} on`}</span>
                      </Checkbox>
                    </TableCell>
                    <TableCell className="min-w-[9rem]" style={draft.off ? MUTED : undefined}>
                      <span className="inline-flex flex-wrap items-center gap-2 font-medium">
                        {rule.label}
                        {changed(rule) && <Mark status="changed">Changed</Mark>}
                      </span>
                      {draft.off && (
                        <span className="block text-[0.75rem]" style={MUTED}>
                          Off: not judged, listed as off in the report
                        </span>
                      )}
                      {problems[rule.id] && (
                        <span role="alert" className="block text-[0.75rem]" style={{ color: 'var(--danger-text)' }}>
                          {problems[rule.id]}
                        </span>
                      )}
                    </TableCell>
                    {adjustable(rule) ? (
                      (['min', 'max'] as const).map((side) => (
                        <TableCell key={side} className="min-w-[7.5rem]">
                          {rule[side] === null ? (
                            <span className="text-sm" style={MUTED}>
                              none
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-2">
                              <NumberInput
                                label={`${rule.label}, ${side === 'min' ? 'lowest' : 'highest'} (${shownUnit(rule)})`}
                                allowEmpty
                                value={typedNumber(draft[side]) ?? null}
                                heldText={typedNumber(draft[side]) === undefined && draft[side] !== '' ? draft[side] : undefined}
                                onValueChange={(value) => update(rule.id, { [side]: value === null ? '' : String(value) })}
                                onRefused={(text) => update(rule.id, { [side]: text })}
                                onEnter={save}
                                disabled={draft.off}
                                className="max-w-24 min-w-20"
                              />
                              <span className="flex-none text-xs" style={MUTED}>
                                {shownUnit(rule)}
                              </span>
                            </span>
                          )}
                        </TableCell>
                      ))
                    ) : (
                      <TableCell colSpan={2} style={MUTED}>
                        Fixed by {platform}; can only be turned off
                      </TableCell>
                    )}
                    <TableCell numeric align="left" style={MUTED}>
                      {original ? formatBound(original) : ''}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        <p className="text-xs" style={MUTED}>
          The listen-only and book rules (one section per file, credits files, retail sample, consistency, channels the same in every file) are kept as in{' '}
          {base ? base.name : 'the profile'}. A copy cannot add a kind of rule the app does not check.
        </p>
        {error && (
          <p ref={refusal} role="alert" className="text-sm" style={{ color: 'var(--danger-text)' }}>
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
