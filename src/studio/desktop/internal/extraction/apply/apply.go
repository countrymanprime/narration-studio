package apply

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"desktop/internal/extraction"
	"desktop/internal/extraction/store"
)

// The sentences a refusal says.
const (
	SentenceLocked      = "The entry is locked."
	sentenceNoCue       = "The quoted line is not in the text."
	sentenceNothing     = "Nothing to review."
	sentenceGone        = "That suggestion is gone."
	sentenceRejected    = "That suggestion was rejected, so it cannot be accepted."
	sentenceKindChange  = "The kind of a suggestion cannot change."
	sentenceSelfRelated = "An entry cannot be related to itself."
)

// The property keys a claim becomes.
var claimKeys = map[extraction.ClaimKind]string{extraction.ClaimTalk: "Says", extraction.ClaimAct: "Does", extraction.ClaimKnow: "Knows"}

// order is the step order of the mock: entries, names, relationships, properties and claims, speakers.
var order = map[extraction.Kind]int{extraction.KindEntry: 0, extraction.KindAlias: 1, extraction.KindRelationship: 2, extraction.KindProperty: 3, extraction.KindClaim: 3, extraction.KindSpeaker: 4}

// Store is the suggestion store as the apply step uses it.
type Store interface {
	List() ([]store.Suggestion, error)
	Settle(bible store.Bible) ([]store.Suggestion, error)
	Restore(previous store.Suggestion) error
	Remove(ids []string) error
}

// Change is one thing a step did to the Story Bible, for the caller's undo step.
type Change struct {
	Op      string
	EntryID string
	Detail  string
}

// Result says what a step did. Before holds each suggestion it changed as it was, so the caller can put them back with Restore.
// A refusal is not an error: Refused is the sentence for the narrator, and nothing was written to the Story Bible.
type Result struct {
	Suggestions []store.Suggestion
	Before      []store.Suggestion
	Changes     []Change
	Refused     string
}

// Preparer is a Bible that can ask ahead, in one go, for what making entries and names one at a time would ask for each (#3660).
// progress is told how many of the names it has asked about.
type Preparer interface {
	Prepare(ctx context.Context, names []string, progress func(done, total int)) error
}

// Watch is how a long step is stopped and followed: each nil field is not used.
type Watch struct {
	// Names is told how many of the new names have been asked about (Preparer).
	Names func(done, total int)
	// Applied is told how many of the suggestions to add have been added or held.
	Applied func(done, total int)
}

// Applier applies suggestions to a Bible and records what it did in a Store.
type Applier struct {
	store Store
	bible Bible
	ctx   context.Context
	watch Watch
}

// Watched is a that stops when ctx ends: the suggestions Settle had not added yet wait with store.ReasonStopped (no later
// Settle adds them until the store's Resume), and Settle answers ctx's error with what it did.
func (a *Applier) Watched(ctx context.Context, watch Watch) *Applier {
	return &Applier{store: a.store, bible: a.bible, ctx: ctx, watch: watch}
}

// New returns an Applier over a store and a Story Bible.
func New(s Store, b Bible) *Applier {
	return &Applier{store: s, bible: b, ctx: context.Background()}
}

type run struct {
	a       *Applier
	res     Result
	before  map[string]store.Suggestion
	touched []string
}

func (a *Applier) newRun() *run { return &run{a: a, before: map[string]store.Suggestion{}} }

// remember notes a suggestion's first state in this run.
func (r *run) remember(s store.Suggestion) {
	if _, seen := r.before[s.ID]; !seen {
		r.before[s.ID] = clone(s)
		r.touched = append(r.touched, s.ID)
	}
}

func (r *run) save(s store.Suggestion) error {
	r.remember(s)
	return r.a.store.Restore(s)
}

func (r *run) finish() (Result, error) {
	all, err := r.a.store.List()
	if err != nil {
		return r.res, err
	}
	for _, id := range r.touched {
		r.res.Before = append(r.res.Before, r.before[id])
		for _, s := range all {
			if s.ID == id {
				r.res.Suggestions = append(r.res.Suggestions, s)
			}
		}
	}
	return r.res, nil
}

func (r *run) log(op, entry, detail string) {
	r.res.Changes = append(r.res.Changes, Change{Op: op, EntryID: entry, Detail: detail})
}

func clone(s store.Suggestion) store.Suggestion {
	if s.Applied != nil {
		a := *s.Applied
		a.Aliases = slices.Clone(a.Aliases)
		s.Applied = &a
	}
	if s.EntryID != nil {
		id := *s.EntryID
		s.EntryID = &id
	}
	return s
}

func find(all []store.Suggestion, id string) (store.Suggestion, bool) {
	for _, s := range all {
		if s.ID == id {
			return clone(s), true
		}
	}
	return store.Suggestion{}, false
}

func fold(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

// resolve finds an entry by id, name or other name, ignoring case, in the order store.Bible does.
func resolve(entries []Entry, ref string) (Entry, bool) {
	key := fold(ref)
	if key == "" {
		return Entry{}, false
	}
	for _, match := range []func(Entry) bool{
		func(e Entry) bool { return fold(e.ID) == key },
		func(e Entry) bool { return fold(e.Name) == key },
		func(e Entry) bool {
			return slices.ContainsFunc(e.Aliases, func(a string) bool { return fold(a) == key })
		},
	} {
		for _, e := range entries {
			if match(e) {
				return e, true
			}
		}
	}
	return Entry{}, false
}

// owner finds the entry that has a name, as its own or as another.
func owner(entries []Entry, name string) (Entry, bool) { return resolve(entries, name) }

func entryByID(entries []Entry, id string) (Entry, bool) {
	for _, e := range entries {
		if e.ID == id {
			return e, true
		}
	}
	return Entry{}, false
}

var categories = []string{"Character", "Place", "Organization", "Lore", "Item", "Event"}

// categoryFor maps a suggestion's type to a Story Bible category; a type the Story Bible has no category for becomes Lore.
func categoryFor(t string) string {
	for _, c := range categories {
		if fold(c) == fold(t) {
			return c
		}
	}
	return "Lore"
}

func setEntryID(s *store.Suggestion, id string) { s.EntryID = &id }

func storeBible(entries []Entry) store.Bible {
	out := make(store.Bible, 0, len(entries))
	for _, e := range entries {
		out = append(out, store.Entry{ID: e.ID, Name: e.Name, Aliases: e.Aliases})
	}
	return out
}

// fits says whether a payload has what its kind needs, so a bad edit is refused before anything is written.
func fits(p store.Payload) bool {
	switch p.Kind {
	case extraction.KindEntry:
		return p.Name != ""
	case extraction.KindAlias:
		return p.Entry != "" && p.Alias != ""
	case extraction.KindProperty:
		return p.Entry != "" && p.Key != "" && p.Value != ""
	case extraction.KindRelationship:
		return p.Entry != "" && p.To != "" && p.Relation != ""
	case extraction.KindClaim:
		_, ok := claimKeys[p.Claim]
		return p.Entry != "" && p.Text != "" && ok
	case extraction.KindSpeaker:
		return p.Quote != "" && p.Speaker != ""
	}
	return false
}

// propertyOf is the key and the text a property or claim suggestion writes.
func propertyOf(p store.Payload) (key, text string) {
	if p.Kind == extraction.KindClaim {
		return claimKeys[p.Claim], p.Text
	}
	return p.Key, p.Value
}

func lines(v string) []string {
	if v == "" {
		return nil
	}
	return strings.Split(v, "\n")
}

func indexKey(props []Property, key string) int {
	return slices.IndexFunc(props, func(p Property) bool { return fold(p.Key) == fold(key) })
}

// applyOne puts one suggestion into the Story Bible. flag is true for an automatic acceptance, which flags what it adds for Review. It
// returns the sentence that says why it could not, with nothing written, or an error from the Story Bible.
func (r *run) applyOne(s *store.Suggestion, flag bool) (problem string, err error) {
	b := r.a.bible
	entries, err := b.Entries()
	if err != nil {
		return "", err
	}
	p := s.Payload
	switch p.Kind {
	case extraction.KindEntry:
		return r.applyEntry(s, p, entries, flag)
	case extraction.KindSpeaker:
		return r.applySpeaker(s, p, entries, flag)
	}
	e, ok := ownEntry(entries, *s)
	if !ok {
		return string(extraction.ReasonUnknownEntry), nil
	}
	if e.Locked {
		return SentenceLocked, nil
	}
	setEntryID(s, e.ID)
	switch p.Kind {
	case extraction.KindAlias:
		if o, owned := owner(entries, p.Alias); owned && o.ID != e.ID {
			return fmt.Sprintf("“%s” is already a name of %s.", p.Alias, o.Name), nil
		}
		if _, has := owner(entries, p.Alias); has {
			return "", nil
		}
		if err := b.SetAliases(e.ID, append(slices.Clone(e.Aliases), p.Alias)); err != nil {
			return "", err
		}
		if flag {
			if err := b.Flag(e.ID, p.Alias); err != nil {
				return "", err
			}
		}
		s.Applied = &store.Applied{EntryID: e.ID, Aliases: []string{p.Alias}}
		r.log("alias", e.ID, p.Alias)
	case extraction.KindRelationship:
		to, ok := otherEnd(entries, *s)
		switch {
		case !ok:
			return fmt.Sprintf("There is no entry “%s”.", p.To), nil
		case to.ID == e.ID:
			return sentenceSelfRelated, nil
		case to.Locked:
			return fmt.Sprintf("“%s” is locked.", to.Name), nil
		}
		if s.ToID == "" {
			s.ToID = to.ID
		}
		if slices.ContainsFunc(e.Relations, func(x Relation) bool { return x.To == to.ID && fold(x.Label) == fold(p.Relation) }) {
			return "", nil
		}
		if err := b.Relate(e.ID, to.ID, p.Relation); err != nil {
			return "", err
		}
		s.Applied = &store.Applied{EntryID: e.ID, ToID: to.ID}
		r.log("relationship", e.ID, p.Relation+" "+to.Name)
	case extraction.KindProperty, extraction.KindClaim:
		return r.applyProperty(s, p, e)
	}
	return "", nil
}

func (r *run) applyEntry(s *store.Suggestion, p store.Payload, entries []Entry, flag bool) (string, error) {
	b := r.a.bible
	hit, ok := resolve(entries, p.Name)
	if !ok {
		for _, a := range p.Aliases {
			if hit, ok = owner(entries, a); ok {
				break
			}
		}
	}
	var free []string
	taken := map[string]bool{fold(p.Name): true}
	for _, a := range p.Aliases {
		if _, owned := owner(entries, a); !owned && !taken[fold(a)] {
			taken[fold(a)] = true
			free = append(free, a)
		}
	}
	if ok {
		if hit.Locked {
			return SentenceLocked, nil
		}
		setEntryID(s, hit.ID)
		var added []string
		for _, a := range append([]string{p.Name}, free...) {
			if _, has := owner(entries, a); !has && !slices.ContainsFunc(added, func(x string) bool { return fold(x) == fold(a) }) {
				added = append(added, a)
			}
		}
		if len(added) > 0 {
			if err := b.SetAliases(hit.ID, append(slices.Clone(hit.Aliases), added...)); err != nil {
				return "", err
			}
			r.log("alias", hit.ID, strings.Join(added, ", "))
		}
		wrote := ""
		if hit.Description == "" && p.Description != "" {
			if err := b.SetDescription(hit.ID, p.Description); err != nil {
				return "", err
			}
			r.log("description", hit.ID, p.Description)
			wrote = p.Description
		}
		if flag {
			for _, a := range added {
				if err := b.Flag(hit.ID, a); err != nil {
					return "", err
				}
			}
		}
		s.Applied = &store.Applied{EntryID: hit.ID, Aliases: added, Description: wrote}
		return "", nil
	}
	id, err := b.Create(p.Name, categoryFor(p.Type), free, p.Description)
	if err != nil {
		return "", err
	}
	if flag {
		if err := b.Flag(id, ""); err != nil {
			return "", err
		}
	}
	setEntryID(s, id)
	s.Applied = &store.Applied{EntryID: id, Created: true}
	r.log("create", id, p.Name)
	return "", nil
}

// applyProperty writes a property, or a claim as the property Says, Does or Knows. A claim adds a line to a key that has other lines; a
// property whose key already says something else is refused, so the narrator's own fact is never overwritten.
func (r *run) applyProperty(s *store.Suggestion, p store.Payload, e Entry) (string, error) {
	key, text := propertyOf(p)
	props := slices.Clone(e.Properties)
	i := indexKey(props, key)
	switch {
	case i < 0:
		props = append(props, Property{Key: key, Value: text})
	case p.Kind == extraction.KindClaim:
		if slices.Contains(lines(props[i].Value), text) {
			return "", nil
		}
		props[i].Value = strings.Join(append(lines(props[i].Value), text), "\n")
	case fold(props[i].Value) == fold(text):
		return "", nil
	default:
		return fmt.Sprintf("The entry already has a property “%s”.", props[i].Key), nil
	}
	if err := r.a.bible.SetProperties(e.ID, props); err != nil {
		return "", err
	}
	s.Applied = &store.Applied{EntryID: e.ID}
	r.log("property", e.ID, key)
	return "", nil
}

func (r *run) applySpeaker(s *store.Suggestion, p store.Payload, entries []Entry, flag bool) (string, error) {
	who, ok := resolve(entries, p.Speaker)
	if !ok {
		return fmt.Sprintf("There is no speaking entry “%s”.", p.Speaker), nil
	}
	if len(s.Evidence) == 0 {
		return sentenceNoCue, nil
	}
	cues, err := r.a.bible.Cues()
	if err != nil {
		return "", err
	}
	ev := s.Evidence[0]
	i := slices.IndexFunc(cues, func(c Cue) bool { return c.ParagraphID == ev.ParagraphID && c.Start <= ev.Start && ev.End <= c.End })
	if i < 0 {
		return sentenceNoCue, nil
	}
	cue := cues[i]
	// A line left with no speaker is filled by the narrator's own acceptance, never by the rule: a line cleared by hand, or
	// by the reject of a suggestion applied with no record of the line before, is marked as chosen.
	// A line set to narration has no speaker by decision, not for want of one (#4257).
	if cue.Source == "narration" || (cue.Corrected && cue.SpeakerID != who.ID && (flag || cue.SpeakerID != "")) {
		return "You already chose the speaker of that line.", nil
	}
	setEntryID(s, who.ID)
	if cue.SpeakerID == who.ID {
		return "", nil
	}
	if err := r.a.bible.CorrectCue(cue.ID, who.ID); err != nil {
		return "", err
	}
	s.Applied = &store.Applied{EntryID: who.ID, PhraseKey: cue.ID, Prior: &store.PriorCue{SpeakerID: cue.SpeakerID, Source: cue.Source, Corrected: cue.Corrected, Reason: cue.Reason}}
	r.log("speaker", who.ID, cue.ID)
	return "", nil
}

// reverseOne takes back what applying a suggestion changed. Names, relationships, properties and speakers go; an entry only when the
// apply step made it and nobody has reviewed it. It returns the sentence that says why it could not, with nothing changed.
func (r *run) reverseOne(s *store.Suggestion) (string, error) {
	a := s.Applied
	if a == nil {
		return "", nil
	}
	b := r.a.bible
	entries, err := b.Entries()
	if err != nil {
		return "", err
	}
	// What is taken back stays known by id, for putting it back: a record from before FromID and ToID has it only here.
	if s.Kind != extraction.KindSpeaker && s.FromID == "" {
		s.FromID = a.EntryID
	}
	if s.ToID == "" {
		s.ToID = a.ToID
	}
	e, present := entryByID(entries, a.EntryID)
	if present && e.Locked {
		return SentenceLocked, nil
	}
	p := s.Payload
	if present && a.Description != "" && e.Description == a.Description {
		if err := b.SetDescription(e.ID, ""); err != nil {
			return "", err
		}
		r.log("description", e.ID, "")
	}
	switch {
	case present && a.Created && e.FlaggedEntry:
		if err := r.deleteEntry(e.ID); err != nil {
			return "", err
		}
		s.EntryID = nil
		r.log("delete", e.ID, e.Name)
	case present && len(a.Aliases) > 0:
		keep := slices.DeleteFunc(slices.Clone(e.Aliases), func(x string) bool { return slices.Contains(a.Aliases, x) })
		if len(keep) != len(e.Aliases) {
			if err := b.SetAliases(e.ID, keep); err != nil {
				return "", err
			}
			r.log("remove-alias", e.ID, strings.Join(a.Aliases, ", "))
		}
	case present && (p.Kind == extraction.KindProperty || p.Kind == extraction.KindClaim):
		if err := r.takeBackProperty(e, p); err != nil {
			return "", err
		}
	case present && p.Kind == extraction.KindRelationship:
		if to, ok := otherEnd(entries, *s); ok {
			if to.Locked {
				return fmt.Sprintf("“%s” is locked.", to.Name), nil
			}
			if err := b.Unrelate(e.ID, to.ID, p.Relation); err != nil {
				return "", err
			}
			r.log("unrelate", e.ID, p.Relation)
		}
	case p.Kind == extraction.KindSpeaker && a.PhraseKey != "":
		cues, err := b.Cues()
		if err != nil {
			return "", err
		}
		if slices.ContainsFunc(cues, func(c Cue) bool { return c.ID == a.PhraseKey && c.SpeakerID == a.EntryID }) {
			undo := func() error { return b.CorrectCue(a.PhraseKey, "") }
			if was := a.Prior; was != nil {
				undo = func() error {
					return b.RestoreCue(Cue{ID: a.PhraseKey, SpeakerID: was.SpeakerID, Source: was.Source, Corrected: was.Corrected, Reason: was.Reason})
				}
			}
			if err := undo(); err != nil {
				return "", err
			}
			r.log("unspeak", a.EntryID, a.PhraseKey)
		}
	}
	s.Applied = nil
	return "", nil
}

func (r *run) takeBackProperty(e Entry, p store.Payload) error {
	key, text := propertyOf(p)
	props := slices.Clone(e.Properties)
	i := indexKey(props, key)
	if i < 0 {
		return nil
	}
	if p.Kind == extraction.KindClaim {
		keep := slices.DeleteFunc(lines(props[i].Value), func(l string) bool { return l == text })
		props[i].Value = strings.Join(keep, "\n")
	} else if fold(props[i].Value) != fold(text) {
		return nil
	} else {
		props[i].Value = ""
	}
	if props[i].Value == "" {
		props = slices.Delete(props, i, i+1)
	}
	if err := r.a.bible.SetProperties(e.ID, props); err != nil {
		return err
	}
	r.log("remove-property", e.ID, key)
	return nil
}

// unflag clears the Review flags an automatic acceptance set, once the narrator has made the suggestion theirs.
func (r *run) unflag(s store.Suggestion) error {
	a := s.Applied
	if a == nil {
		return nil
	}
	entries, err := r.a.bible.Entries()
	if err != nil {
		return err
	}
	e, ok := entryByID(entries, a.EntryID)
	if !ok {
		return nil
	}
	if a.Created && e.FlaggedEntry {
		if err := r.a.bible.Unflag(e.ID, ""); err != nil {
			return err
		}
	}
	for _, alias := range a.Aliases {
		if slices.Contains(e.FlaggedAliases, alias) {
			if err := r.a.bible.Unflag(e.ID, alias); err != nil {
				return err
			}
		}
	}
	return nil
}

func refused(sentence string) Result { return Result{Refused: sentence} }

// hold keeps an undecided suggestion waiting with the sentence that says why.
func hold(s *store.Suggestion, sentence string) {
	s.Status, s.Reason = extraction.StatusNeedsVerification, sentence
}

// Accept makes a suggestion the narrator's, with its payload replaced by edited when that is given, and applies it if it was not already.
// Accepting an entry or a name is the review of it, so its Review flag goes. When it cannot be applied the suggestion waits with the
// sentence, and nothing is written to the Story Bible.
func (a *Applier) Accept(id string, edited *store.Payload) (Result, error) {
	all, err := a.store.List()
	if err != nil {
		return Result{}, err
	}
	s, ok := find(all, id)
	switch {
	case !ok:
		return refused(sentenceGone), nil
	case s.Status == extraction.StatusRejected:
		return refused(sentenceRejected), nil
	case edited != nil && edited.Kind != s.Kind:
		return refused(sentenceKindChange), nil
	case edited != nil && !fits(*edited):
		return refused(fmt.Sprintf("A %s suggestion's text does not fit its kind.", s.Kind)), nil
	}
	r := a.newRun()
	entries, err := a.bible.Entries()
	if err != nil {
		return Result{}, err
	}
	was := s.Payload
	follow(&s, entries)
	if edited != nil {
		renamed := *edited
		if renamed.Entry == was.Entry {
			renamed.Entry = s.Payload.Entry
		}
		if renamed.To == was.To {
			renamed.To = s.Payload.To
		}
		if problem, err := a.trial(s, renamed); err != nil || problem != "" {
			return r.refuse(s, problem, err)
		}
		if problem, err := r.reverseOne(&s); err != nil || problem != "" {
			return r.refuse(s, problem, err)
		}
		s.Edit(renamed)
	}
	if s.Applied == nil {
		if problem, err := r.applyOne(&s, false); err != nil || problem != "" {
			return r.refuse(s, problem, err)
		}
	}
	if err := r.unflag(s); err != nil {
		return r.res, err
	}
	s.Status, s.Reason = extraction.StatusAccepted, ""
	if err := r.save(s); err != nil {
		return r.res, err
	}
	res, err := r.settle()
	if err != nil || s.Suggested == nil || s.Applied == nil || !s.Applied.Created {
		return res, err
	}
	return res, a.stamp(s.ID)
}

// stamp records what an edited acceptance left in the entry it created, once everything that waited for it has attached.
func (a *Applier) stamp(id string) error {
	all, err := a.store.List()
	if err != nil {
		return err
	}
	s, ok := find(all, id)
	if !ok || s.Applied == nil {
		return nil
	}
	s = clone(s)
	if s.Applied.Made, err = a.left(s.Applied.EntryID); err != nil {
		return err
	}
	return a.store.Restore(s)
}

// left fingerprints an entry and what points at it: relationships to it and lines it speaks.
func (a *Applier) left(id string) (string, error) {
	entries, err := a.bible.Entries()
	if err != nil {
		return "", err
	}
	cues, err := a.bible.Cues()
	if err != nil {
		return "", err
	}
	entry, _ := entryByID(entries, id)
	var about []string
	for _, e := range entries {
		for _, r := range e.Relations {
			if r.To == id {
				about = append(about, e.ID+"\x00"+r.Label)
			}
		}
	}
	for _, c := range cues {
		if c.SpeakerID == id {
			about = append(about, c.ID)
		}
	}
	slices.Sort(about)
	whole, err := json.Marshal(struct {
		Entry Entry
		About []string
	}{entry, about})
	return fmt.Sprintf("%x", sha256.Sum256(whole)), err
}

// Unedit takes back what an accepted suggestion's edited text applied and gives the suggestion its suggested text again, to be
// decided. One that was not edited is left as it is.
func (a *Applier) Unedit(id string) (Result, error) {
	all, err := a.store.List()
	if err != nil {
		return Result{}, err
	}
	s, ok := find(all, id)
	if !ok {
		return refused(sentenceGone), nil
	}
	if s.Suggested == nil || s.Status != extraction.StatusAccepted {
		return Result{}, nil
	}
	r := a.newRun()
	// Accepting cleared the Review flag, which is what reverseOne deletes a created entry by, so an entry the edited text made
	// is removed here, while it still is only what that text made.
	if s.Kind == extraction.KindEntry && s.Applied != nil && s.Applied.Created {
		entries, err := a.bible.Entries()
		if err != nil {
			return Result{}, err
		}
		if e, present := entryByID(entries, s.Applied.EntryID); present {
			now, err := a.left(e.ID)
			if err != nil {
				return Result{}, err
			}
			switch {
			case e.Locked:
				return refused(SentenceLocked), nil
			case now != s.Applied.Made:
				return refused(fmt.Sprintf("“%s” has been changed or used since you accepted it, so the acceptance was not undone.", e.Name)), nil
			}
			if err := r.deleteEntry(e.ID); err != nil {
				return Result{}, err
			}
			r.log("delete", e.ID, e.Name)
		}
		s.Applied, s.EntryID = nil, nil
	}
	entries, err := a.bible.Entries()
	if err != nil {
		return Result{}, err
	}
	follow(&s, entries)
	if problem, err := r.reverseOne(&s); err != nil || problem != "" {
		if err != nil {
			return r.res, err
		}
		return refused(problem), nil
	}
	s.Payload, s.Suggested = *s.Suggested, nil
	if err := r.save(s); err != nil {
		return r.res, err
	}
	return r.finish()
}

// refuse records why a suggestion could not be applied: it waits, with the sentence, and the caller is told.
func (r *run) refuse(s store.Suggestion, problem string, err error) (Result, error) {
	if err != nil {
		return r.res, err
	}
	hold(&s, problem)
	if err := r.save(s); err != nil {
		return r.res, err
	}
	res, err := r.finish()
	res.Refused = problem
	return res, err
}

// Reject takes back what a suggestion changed and keeps it as a tombstone, so it is not offered again. A suggestion about a locked
// entry cannot be taken back; that is refused with nothing changed.
func (a *Applier) Reject(id string) (Result, error) {
	all, err := a.store.List()
	if err != nil {
		return Result{}, err
	}
	s, ok := find(all, id)
	if !ok {
		return refused(sentenceGone), nil
	}
	r := a.newRun()
	if problem, err := r.reverseOne(&s); err != nil || problem != "" {
		if err != nil {
			return r.res, err
		}
		return refused(problem), nil
	}
	s.Status, s.Reason = extraction.StatusRejected, ""
	if err := r.save(s); err != nil {
		return r.res, err
	}
	return r.settle()
}

// Review makes an automatic acceptance the narrator's and clears the Review flag it set. A suggestion that still needs verification is
// decided with Accept.
func (a *Applier) Review(id string) (Result, error) {
	all, err := a.store.List()
	if err != nil {
		return Result{}, err
	}
	s, ok := find(all, id)
	if !ok {
		return refused(sentenceGone), nil
	}
	if s.Status != extraction.StatusAcceptedAuto || s.Reason != "" || s.Applied == nil {
		return refused(sentenceNothing), nil
	}
	if entries, err := a.bible.Entries(); err != nil {
		return Result{}, err
	} else if e, present := entryByID(entries, s.Applied.EntryID); present && e.Locked {
		return refused(SentenceLocked), nil
	}
	r := a.newRun()
	if err := r.unflag(s); err != nil {
		return r.res, err
	}
	s.Status = extraction.StatusAccepted
	if err := r.save(s); err != nil {
		return r.res, err
	}
	return r.settle()
}

// Withdraw is the undo of an import: it takes back what each suggestion applied, in the reverse of the step order (speakers first,
// entries last), removes the suggestions without leaving a tombstone, and settles the rest, so a suggestion about an entry that went
// waits again. An id that is not stored is passed over. When any of them is about a locked entry, it is refused with nothing changed.
func (a *Applier) Withdraw(ids []string) (Result, error) {
	all, err := a.store.List()
	if err != nil {
		return Result{}, err
	}
	entries, err := a.bible.Entries()
	if err != nil {
		return Result{}, err
	}
	var going []store.Suggestion
	for _, s := range all {
		if !slices.Contains(ids, s.ID) {
			continue
		}
		if problem := lockedFor(entries, s); problem != "" {
			return refused(problem), nil
		}
		going = append(going, clone(s))
	}
	slices.SortStableFunc(going, func(x, y store.Suggestion) int { return order[y.Kind] - order[x.Kind] })
	r := a.newRun()
	removed := make([]string, 0, len(going))
	for i := range going {
		r.remember(going[i])
		if problem, err := r.reverseOne(&going[i]); err != nil || problem != "" {
			if err != nil {
				return r.res, err
			}
			return refused(problem), nil
		}
		removed = append(removed, going[i].ID)
	}
	if err := a.store.Remove(removed); err != nil {
		return r.res, err
	}
	// finish reports the removed ones in Before only, since they are gone.
	return r.settle()
}

// ownEntry is the entry a suggestion is about: the one with the id it recorded, whatever that is called now, else the one its
// name finds (#4752, #4753). A file written before FromID has only EntryID.
func ownEntry(entries []Entry, s store.Suggestion) (Entry, bool) {
	id := s.FromID
	if id == "" && s.EntryID != nil {
		id = *s.EntryID
	}
	if e, ok := entryByID(entries, id); ok {
		return e, true
	}
	return resolve(entries, s.Payload.Entry)
}

// otherEnd is the entry a relationship points at, found as ownEntry finds its own.
func otherEnd(entries []Entry, s store.Suggestion) (Entry, bool) {
	if s.Applied != nil && s.Applied.ToID != "" {
		if to, ok := entryByID(entries, s.Applied.ToID); ok {
			return to, true
		}
	}
	if to, ok := entryByID(entries, s.ToID); ok {
		return to, true
	}
	return resolve(entries, s.Payload.To)
}

// follow names a suggestion's entries as they are called now, in what it says and in what was first suggested. A name that
// still finds its entry, another of its names included, is the narrator's text and stays.
func follow(s *store.Suggestion, entries []Entry) {
	renamed := func(name string, e Entry, ok bool) string {
		if !ok {
			return name
		}
		if named, found := resolve(entries, name); found && named.ID == e.ID {
			return name
		}
		return e.Name
	}
	entry, to := s.Payload.Entry, s.Payload.To
	if entry != "" {
		e, ok := ownEntry(entries, *s)
		s.Payload.Entry = renamed(entry, e, ok)
	}
	if s.Kind == extraction.KindRelationship {
		e, ok := otherEnd(entries, *s)
		s.Payload.To = renamed(to, e, ok)
	}
	if s.Suggested != nil {
		suggested := *s.Suggested
		if suggested.Entry == entry {
			suggested.Entry = s.Payload.Entry
		}
		if suggested.To == to {
			suggested.To = s.Payload.To
		}
		s.Suggested = &suggested
	}
}

// readOnly is the store of a trial: it reads what is there and writes nothing.
type readOnly struct{ Store }

func (readOnly) Restore(store.Suggestion) error { return nil }
func (readOnly) Remove([]string) error          { return nil }

// trial says why taking s back and adding its edited text would be refused, on a copy of the Story Bible, so that a refusal
// has written nothing.
func (a *Applier) trial(s store.Suggestion, edited store.Payload) (string, error) {
	entries, err := a.bible.Entries()
	if err != nil {
		return "", err
	}
	cues, err := a.bible.Cues()
	if err != nil {
		return "", err
	}
	copied := &FakeBible{Entities: entries, CueList: cues}
	if rule, ok := a.bible.(NameRule); ok {
		copied.Same = rule.SameName
	}
	r := (&Applier{ctx: a.ctx, store: readOnly{a.store}, bible: copied}).newRun()
	s = clone(s)
	if problem, err := r.reverseOne(&s); err != nil || problem != "" {
		return problem, err
	}
	s.Edit(edited)
	return r.applyOne(&s, false)
}

// NameRule is a Bible that takes more names for one than case alone does; a trial holds an edit to it.
type NameRule interface{ SameName(a, b string) bool }

// lockedFor is the sentence that refuses taking back what s applied, or "" when nothing it touched is locked.
func lockedFor(entries []Entry, s store.Suggestion) string {
	if s.Applied == nil {
		return ""
	}
	if e, ok := entryByID(entries, s.Applied.EntryID); ok && e.Locked {
		return SentenceLocked
	}
	if s.Payload.Kind == extraction.KindRelationship {
		if to, ok := otherEnd(entries, s); ok && to.Locked {
			return fmt.Sprintf("“%s” is locked.", to.Name)
		}
	}
	return ""
}

// Settle points suggestions at the entries that exist now, gives each undecided one the status its data says, applies the ones that are
// accepted automatically (flagged Review) and takes back the ones that no longer are. Accepted and rejected suggestions are never touched.
func (a *Applier) Settle() (Result, error) { return a.newRun().settle() }

func (r *run) settle() (Result, error) {
	a := r.a
	for pass := 0; pass < 2; pass++ {
		entries, err := a.bible.Entries()
		if err != nil {
			return r.res, err
		}
		before, err := a.store.List()
		if err != nil {
			return r.res, err
		}
		changed, err := a.store.Settle(storeBible(entries))
		if err != nil {
			return r.res, err
		}
		for _, c := range changed {
			if old, ok := find(before, c.ID); ok {
				r.remember(old)
			}
		}
		all, err := a.store.List()
		if err != nil {
			return r.res, err
		}
		var undecided []store.Suggestion
		for _, s := range all {
			if s.Status == extraction.StatusAcceptedAuto || s.Status == extraction.StatusNeedsVerification {
				undecided = append(undecided, s)
			}
		}
		slices.SortStableFunc(undecided, func(x, y store.Suggestion) int { return order[x.Kind] - order[y.Kind] })
		total := 0
		for _, s := range undecided {
			if toAdd(s) {
				total++
			}
		}
		if preparer, ok := a.bible.(Preparer); ok && pass == 0 {
			if err := preparer.Prepare(a.ctx, newNames(undecided, entries), a.watch.Names); err != nil {
				if a.ctx.Err() != nil {
					return r.stop(undecided)
				}
				return r.res, err
			}
		}
		work, added := false, 0
		if total > 0 && a.watch.Applied != nil {
			a.watch.Applied(0, total)
		}
		for i, s := range undecided {
			if a.ctx.Err() != nil {
				return r.stop(undecided[i:])
			}
			s = clone(s)
			switch {
			case toAdd(s):
				problem, err := r.applyOne(&s, true)
				if err != nil {
					return r.res, err
				}
				if problem != "" {
					hold(&s, problem)
				}
				if problem != "" || s.Applied != nil {
					if err := r.save(s); err != nil {
						return r.res, err
					}
					work = true
				}
				if added++; a.watch.Applied != nil {
					a.watch.Applied(added, total)
				}
			case s.Status == extraction.StatusNeedsVerification && s.Applied != nil:
				if problem, err := r.reverseOne(&s); err != nil || problem != "" {
					if err != nil {
						return r.res, err
					}
					continue
				}
				if err := r.save(s); err != nil {
					return r.res, err
				}
				work = true
			}
		}
		if !work {
			break
		}
	}
	if err := r.relink(); err != nil {
		return r.res, err
	}
	return r.finish()
}

// toAdd is whether settle adds s to the Story Bible.
func toAdd(s store.Suggestion) bool {
	return s.Status == extraction.StatusAcceptedAuto && s.Applied == nil
}

// added says whether a suggestion is a relationship the narrator or the rule has put in the Story Bible.
func added(s store.Suggestion) bool {
	return s.Kind == extraction.KindRelationship && s.Applied != nil && s.Applied.EntryID != "" && (s.Status == extraction.StatusAccepted || s.Status == extraction.StatusAcceptedAuto)
}

// joined says whether from has a relationship to the entry with this id under this label.
func joined(from Entry, to, label string) bool {
	return slices.ContainsFunc(from.Relations, func(x Relation) bool { return x.To == to && fold(x.Label) == fold(label) })
}

// deleteEntry deletes an entry, first recording which added relationships go with it (#4733). One the narrator had already
// removed by hand is not there to be lost.
func (r *run) deleteEntry(id string) error {
	a := r.a
	entries, err := a.bible.Entries()
	if err != nil {
		return err
	}
	all, err := a.store.List()
	if err != nil {
		return err
	}
	for _, s := range all {
		if !added(s) || s.Applied.Lost {
			continue
		}
		from, ok := entryByID(entries, s.Applied.EntryID)
		if !ok {
			continue
		}
		target := s.Applied.ToID
		if target == "" {
			if to, ok := resolve(entries, s.Payload.To); ok {
				target = to.ID
			}
		}
		if from.ID != id && target != id {
			continue
		}
		s = clone(s)
		if joined(from, target, s.Payload.Relation) {
			s.Applied.Lost = true
		} else {
			// Removed by hand before now: nothing of it is in the Story Bible, so there is nothing to put back.
			s.Applied.EntryID, s.Applied.ToID = "", ""
		}
		if err := r.save(s); err != nil {
			return err
		}
	}
	return a.bible.Delete(id)
}

// relink puts back a lost relationship once an entry answers to each of its names again. The suggestion keeps its status while
// it waits: what the narrator accepted stays accepted. It also notices an entry deleted outside this step, by its missing id.
func (r *run) relink() error {
	a := r.a
	all, err := a.store.List()
	if err != nil {
		return err
	}
	all = slices.DeleteFunc(all, func(s store.Suggestion) bool { return !added(s) })
	if len(all) == 0 {
		return nil
	}
	// Read once, and again only after a change: a read of a large Story Bible is slow.
	entries, err := a.bible.Entries()
	if err != nil {
		return err
	}
	byID := make(map[string]bool, len(entries))
	for _, e := range entries {
		byID[e.ID] = true
	}
	for _, s := range all {
		lost := s.Applied.Lost
		if !lost {
			switch {
			case !byID[s.Applied.EntryID]:
				lost = true
			case s.Applied.ToID != "":
				lost = !byID[s.Applied.ToID]
			default:
				// Recorded before ToID: a renamed target keeps the label, so it is not taken for lost.
				from, _ := entryByID(entries, s.Applied.EntryID)
				_, toOK := resolve(entries, s.Payload.To)
				lost = !toOK && !slices.ContainsFunc(from.Relations, func(x Relation) bool { return fold(x.Label) == fold(s.Payload.Relation) })
			}
		}
		if !lost {
			continue
		}
		s = clone(s)
		from, fromOK := entryByID(entries, s.Applied.EntryID)
		if !fromOK {
			from, fromOK = ownEntry(entries, s)
		}
		to, toOK := otherEnd(entries, s)
		if !fromOK || !toOK || from.ID == to.ID || from.Locked || to.Locked {
			if !s.Applied.Lost {
				s.Applied.Lost = true
				if err := r.save(s); err != nil {
					return err
				}
			}
			continue
		}
		// A merge has already moved the relationship to the entry that took the name.
		if !joined(from, to.ID, s.Payload.Relation) {
			if err := a.bible.Relate(from.ID, to.ID, s.Payload.Relation); err != nil {
				return err
			}
			r.log("relationship", from.ID, s.Payload.Relation+" "+to.Name)
			if entries, err = a.bible.Entries(); err != nil {
				return err
			}
		}
		s.Applied.EntryID, s.Applied.ToID, s.Applied.Lost = from.ID, to.ID, false
		setEntryID(&s, from.ID)
		if err := r.save(s); err != nil {
			return err
		}
	}
	return nil
}

// newNames are the names and other names the suggestions to add would give the Story Bible that no entry has yet.
func newNames(undecided []store.Suggestion, entries []Entry) []string {
	var names []string
	seen := map[string]bool{}
	for _, s := range undecided {
		if !toAdd(s) {
			continue
		}
		var candidates []string
		switch s.Payload.Kind {
		case extraction.KindEntry:
			candidates = append([]string{s.Payload.Name}, s.Payload.Aliases...)
		case extraction.KindAlias:
			candidates = []string{s.Payload.Alias}
		}
		for _, name := range candidates {
			if _, has := owner(entries, name); !has && fold(name) != "" && !seen[name] {
				seen[name] = true
				names = append(names, name)
			}
		}
	}
	return names
}

// stop holds what was still to add, so the list never says a suggestion is in the Story Bible when it is not, and answers the
// context's error.
func (r *run) stop(rest []store.Suggestion) (Result, error) {
	for _, s := range rest {
		if !toAdd(s) {
			continue
		}
		s = clone(s)
		hold(&s, store.ReasonStopped)
		if err := r.save(s); err != nil {
			return r.res, err
		}
	}
	res, err := r.finish()
	if err != nil {
		return res, err
	}
	return res, r.a.ctx.Err()
}
