"""page_times.py never answers a dialog on its own: an answer changes settings and the project (#4338)."""

from __future__ import annotations

import sys
import types
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))


class Button:
    def __init__(self, name: str) -> None:
        self.name = name

    def getRoleName(self) -> str:
        return "push button"


def load(monkeypatch: pytest.MonkeyPatch, buttons: list[Button], clicked: list[str]):
    """page_times over a fake window: real_app needs the Linux accessibility bus."""
    fake = types.ModuleType("real_app")
    fake.app = lambda: None
    fake.walk = lambda _: [(0, button) for button in buttons]
    fake.click = lambda button: clicked.append(button.name)
    monkeypatch.setitem(sys.modules, "real_app", fake)
    monkeypatch.delitem(sys.modules, "page_times", raising=False)
    import page_times

    monkeypatch.setattr(page_times.time, "sleep", lambda _: None)
    return page_times


def test_a_dialog_is_named_and_left_alone(monkeypatch: pytest.MonkeyPatch) -> None:
    clicked: list[str] = []
    page_times = load(monkeypatch, [Button("Close"), Button("NOT NOW")], clicked)
    with pytest.raises(LookupError, match="Not now.*--answer-dialogs"):
        page_times.press("Script", tries=2)
    assert clicked == []


def test_a_dialog_is_answered_no_when_asked_to(monkeypatch: pytest.MonkeyPatch) -> None:
    clicked: list[str] = []
    page_times = load(monkeypatch, [Button("Close"), Button("NOT NOW")], clicked)
    with pytest.raises(LookupError):
        page_times.press("Script", tries=1, answer_dialogs=True)
    assert clicked == ["NOT NOW"]


def test_the_pages_own_reads_leave_timers_and_delayed_reads_out(monkeypatch: pytest.MonkeyPatch) -> None:
    page_times = load(monkeypatch, [], [])
    seen = [(0.4, "PickupsList", 400.0), (6.0, "TracksStamp", 5500.0), (12.0, "FindingsList", 100.0)]
    assert page_times.page_reads_end(seen) == 0.4


def test_the_polls_bootstrap_is_left_out_and_the_opening_one_counts(monkeypatch: pytest.MonkeyPatch) -> None:
    page_times = load(monkeypatch, [], [])
    seen = [(0.5, "Bootstrap", 400.0), (0.6, "DawProjectState", 100.0), (4.2, "DawProjectState", 100.0), (4.2, "Bootstrap", 100.0)]
    assert page_times.page_reads_end(seen) == 0.5
