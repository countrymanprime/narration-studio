# Proof flag corpus

How many of Proof's flags are real ([#3782](https://github.com/countrymanprime/narration-studio/issues/3782)). Read by
[`corpus_test.go`](../../../src/studio/desktop/internal/comparerun/corpus_test.go), which runs the product's alignment and
markers over these word lists and scores every flag against the labels.

```bash
cd src/studio/desktop && go test ./internal/comparerun -run ProofFlags -v
```

`-v` prints each false flag and the totals.

**Provisional.** Public-domain audio, labelled from two speech models, not by ear. A re-run on the owner's own material is
pending ([product rules](../../../.claude/rules/product-rules.md), development data).

## What is here

| Path | What |
| --- | --- |
| `words/*.json` | Word timings of the seven readings in [the LibriVox Alice corpus](../audio/librivox-alice/README.md) (same ids, readers and sources; public domain, no audio here) from Whisper `small`, Transcript Compare's default model, at the revision `config/whisper-assets.json` pins. The opening LibriVox notice and closing credit are cut. |
| `manuscript.json` | The chapters read, as `alice_text.manuscript_json` writes them from Project Gutenberg eBook #11. |
| `labels.json` | `deviations`: each place the narrator said something else than the manuscript. `planted`: manuscript changes made under a faithful reading, for exact ground truth. |

## How a deviation was labelled

A flag counted as real when Whisper `small` and the committed `large-v3-turbo` timings both heard words other than the
manuscript's, and the difference was not a spelling, a homophone, a number's form or a stretched sound. A difference only
one model heard is not labelled. Both models can share a mistake (`toffee` heard as `coffee` may be one), and a slip both
missed is not here.

A flag is **true** when it covers a labelled deviation (its time and its words, with quote marks at a word's edge ignored),
and **false** otherwise. Each deviation makes at most one flag true.

## Measured on 2027-01-02

30 true, 90 false: precision 0.250. All 11 planted changes are flagged. Before a word split or joined by the recogniser
("o clock" for "o’clock") compared as one: 30 true, 96 false. Before words said alike but spelled differently
(hare and hair, gryphon and griffin) compared as one ([#5226](https://github.com/countrymanprime/narration-studio/issues/5226)):
30 true, 180 false. Before British and American spellings did ([#3779](https://github.com/countrymanprime/narration-studio/issues/3779)):
30 true, 187 false.

Before quote marks at a word's edge were dropped ([#5200](https://github.com/countrymanprime/narration-studio/issues/5200))
the same words gave 30 true and 699 false (precision 0.041): 284 false flags were a mark left on a word (`‘and` against
`and`) and 221 were a mark on its own, reported as a skipped word.

## Changing it

The test fails when a deviation or planted change stops being flagged, and when precision drops or false flags rise past
the floor and ceiling in the test. A comparison change that does better lowers `corpusFalseCeiling` and raises
`corpusPrecisionFloor`, and states the before and after counts in its pull request. A new flag that is real gets a
deviation, with what both models heard as its reason.
