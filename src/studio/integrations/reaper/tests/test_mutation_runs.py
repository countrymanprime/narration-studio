"""Every mutation is checked once by a run of the harness. CI runs them on Linux only (Test (Linux quick), Main health, the post-merge
checks): Windows runs the characterization tests, so nothing there depends on the checks being split or repeated."""

from __future__ import annotations

import contextlib
import io
import json
import unittest
from pathlib import Path
from unittest import mock

import mutations

TESTS_DIR = Path(__file__).parent
ENTRIES = json.loads((TESTS_DIR / "mutations.json").read_text(encoding="utf-8"))


class MutationRuns(unittest.TestCase):
    def test_a_run_checks_every_mutation_once(self) -> None:
        seen: list[dict] = []

        def check(_tests_dir: Path, _reaper_dir: Path, _run_suite: object, entry: dict) -> tuple[str, str]:
            seen.append(entry)
            return "caught", f"  caught: {entry['name']}"

        # run_mutations prints a line per mutation; `lint` runs this test on Windows, whose log must not read as a mutation run.
        out = io.StringIO()
        with mock.patch.object(mutations, "_check", check), contextlib.redirect_stdout(out):
            status = mutations.run_mutations(TESTS_DIR, TESTS_DIR.parent, mock.Mock(), jobs=1)
        self.assertEqual(status, 0)
        equivalent = [entry for entry in ENTRIES if mutations.sys.platform in entry.get("equivalent_on", ())]
        # Whole entries, in file order, not names: a few mutations share a name.
        expected = [entry for entry in ENTRIES if entry not in equivalent]
        self.assertEqual(seen, expected)
        self.assertIn(f"{len(expected)} of {len(expected)} mutations caught", out.getvalue())

    def test_one_surviving_mutation_fails_the_run(self) -> None:
        seen: list[dict] = []

        def check(_tests_dir: Path, _reaper_dir: Path, _run_suite: object, entry: dict) -> tuple[str, str]:
            seen.append(entry)
            return ("survived", "  SURVIVED") if len(seen) == 3 else ("caught", "  caught")

        with mock.patch.object(mutations, "_check", check), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(mutations.run_mutations(TESTS_DIR, TESTS_DIR.parent, mock.Mock(), jobs=1), 1)


if __name__ == "__main__":
    unittest.main()
