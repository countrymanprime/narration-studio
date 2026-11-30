"""The mutation shards (tests/mutations.py shard_entries) hold every mutation exactly once, whatever the count."""

from __future__ import annotations

import json
import os
import unittest
from pathlib import Path
from unittest import mock

import mutations
import run_lua_tests
from mutations import parse_shard, shard_entries

ENTRIES = json.loads((Path(__file__).parent / "mutations.json").read_text(encoding="utf-8"))


class MutationShards(unittest.TestCase):
    def test_the_shards_hold_every_mutation_once(self) -> None:
        for count in (1, 2, 3, 4, 5, 7):
            shards = [shard_entries(ENTRIES, (index, count)) for index in range(1, count + 1)]
            # By identity, not name: a few mutations share a name.
            held = [id(entry) for shard in shards for entry in shard]
            self.assertEqual(sorted(held), sorted(id(entry) for entry in ENTRIES), f"{count} shards")
            self.assertEqual(len(held), len(set(held)), f"{count} shards: a mutation is in two shards")

    def test_the_shards_hold_every_entry_once_whatever_the_length(self) -> None:
        # 756 divides by most counts; a split that drops a remainder (contiguous halves by floor division) only shows on lengths that do not.
        for length in (0, 1, 2, 11, 757):
            entries = [{"name": f"m{i}"} for i in range(length)]
            for count in (1, 2, 3, 5):
                held = [id(entry) for index in range(1, count + 1) for entry in shard_entries(entries, (index, count))]
                self.assertEqual(sorted(held), sorted(id(entry) for entry in entries), f"{length} entries in {count} shards")

    def test_two_shards_are_within_one_entry_of_each_other(self) -> None:
        first, second = shard_entries(ENTRIES, (1, 2)), shard_entries(ENTRIES, (2, 2))
        self.assertLessEqual(abs(len(first) - len(second)), 1)

    def test_no_shard_is_all_of_them(self) -> None:
        self.assertEqual(shard_entries(ENTRIES, None), ENTRIES)

    def test_a_shard_names_an_index_inside_its_count(self) -> None:
        self.assertEqual(parse_shard("2/3"), (2, 3))
        # The refusals scripts/ci/coverage-gate.mjs parseShard makes (coverage-gate.test.mjs), so the two parsers do not drift apart.
        for bad in ("", "0/2", "3/2", "0/3", "4/3", "1", "2", "a/3", "a/b", "1/2/3"):
            with self.assertRaises(ValueError, msg=bad):
                parse_shard(bad)

    def test_run_mutations_checks_only_its_shard(self) -> None:
        # Without this a run_mutations that ignored `shard` would pass every test above and give no speedup.
        seen: list[dict] = []

        def check(_tests_dir: Path, _reaper_dir: Path, _run_suite: object, entry: dict) -> tuple[str, str]:
            seen.append(entry)
            return "caught", f"  caught: {entry['name']}"

        with mock.patch.object(mutations, "_check", check):
            status = mutations.run_mutations(Path(__file__).parent, Path(__file__).parent.parent, mock.Mock(), jobs=1, shard=(2, 2))
        self.assertEqual(status, 0)
        equivalent = [entry for entry in ENTRIES if mutations.sys.platform in entry.get("equivalent_on", ())]
        expected = [entry for entry in shard_entries(ENTRIES, (2, 2)) if entry not in equivalent]
        self.assertEqual([entry["name"] for entry in seen], [entry["name"] for entry in expected])

    def test_the_harness_reads_the_shard_from_the_environment(self) -> None:
        # `$MUTATION_SHARD` is how the workflow hands the shard to the harness; without it both Windows shards would check everything.
        for env, want in (("2/2", (2, 2)), ("", None)):
            with (
                mock.patch.dict(os.environ, {"MUTATION_SHARD": env}),
                mock.patch.object(run_lua_tests, "run_suite", return_value=(1, 0, [])),
                mock.patch.object(mutations, "run_mutations", return_value=0) as run,
                mock.patch("sys.argv", ["run_lua_tests.py", "--mutations"]),
            ):
                self.assertEqual(run_lua_tests.main(), 0)
            self.assertEqual(run.call_args.kwargs["shard"], want, f"MUTATION_SHARD={env!r}")


if __name__ == "__main__":
    unittest.main()
