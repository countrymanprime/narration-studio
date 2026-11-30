"""The mutation shards (tests/mutations.py shard_entries) hold every mutation exactly once, whatever the count."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

from mutations import parse_shard, shard_entries

ENTRIES = json.loads((Path(__file__).parent / "mutations.json").read_text(encoding="utf-8"))


class MutationShards(unittest.TestCase):
    def test_the_shards_hold_every_mutation_once(self) -> None:
        for count in (1, 2, 3, 4, 7):
            shards = [shard_entries(ENTRIES, (index, count)) for index in range(1, count + 1)]
            # By identity, not name: a few mutations share a name.
            held = [id(entry) for shard in shards for entry in shard]
            self.assertEqual(sorted(held), sorted(id(entry) for entry in ENTRIES), f"{count} shards")
            self.assertEqual(len(held), len(set(held)), f"{count} shards: a mutation is in two shards")

    def test_two_shards_are_within_one_entry_of_each_other(self) -> None:
        first, second = shard_entries(ENTRIES, (1, 2)), shard_entries(ENTRIES, (2, 2))
        self.assertLessEqual(abs(len(first) - len(second)), 1)

    def test_no_shard_is_all_of_them(self) -> None:
        self.assertEqual(shard_entries(ENTRIES, None), ENTRIES)

    def test_a_shard_names_an_index_inside_its_count(self) -> None:
        self.assertEqual(parse_shard("2/3"), (2, 3))
        for bad in ("", "0/2", "3/2", "1", "a/b", "1/2/3"):
            with self.assertRaises(ValueError, msg=bad):
                parse_shard(bad)


if __name__ == "__main__":
    unittest.main()
