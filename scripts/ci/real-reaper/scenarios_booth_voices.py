"""Real-REAPER scenarios, group 7: phase 0 of recording to character sub-tracks in the Booth (#2251).

A chapter is a folder track whose children are its voices (docs/research/2026-10-30-booth-sub-track-recording.md, section 2). These rows
prove what REAPER does with that shape before any app change: what it writes for a folder, that arming a child records on the child and
not on the folder, what a stop/re-arm/record switch costs, what a live arm change during a take does, what Undo takes back, that FX on a
child or on the folder reach the children's items, and how the bridge's Editing play and chapter_track_state read a folder whose items
are all on its children. They act through the product's own commands where one exists and through `ci_exec` snippets otherwise.
Measurements go in the row detail; the research doc records them (section 6a). The JACK dummy device records silence. `booth_voices`
is a research group, not a capability in reaper.go: nothing is promoted by these rows.
"""

from __future__ import annotations

import itertools
import time
from pathlib import Path

from scenario import Env, near, scenario
from scenarios_playtrack import mix_tones, narrator_state, play_range, stop_by_hand
from scenarios_transport import play_state

VOICES = ("Narrator", "Veyra", "Drone")


def folder_book(env: Env, *, audio: bool = False) -> dict:
    """Chapter 3 is a folder holding Narrator, Veyra and Drone; Chapter 4 is a flat track after it; saved and reopened.

    With `audio`, Narrator holds tone_a and Veyra tone_b at 0-8 s (items on the children only, none on the folder), Chapter 4 tone_c at 0-8 s.
    Answers the track GUIDs by name."""
    return env.lua(
        """
        local folder = ci.add_track('Chapter 3')
        local narrator = ci.add_track('Narrator')
        local veyra = ci.add_track('Veyra')
        local drone = ci.add_track('Drone')
        local flat = ci.add_track('Chapter 4')
        reaper.SetMediaTrackInfo_Value(folder, 'I_FOLDERDEPTH', 1)
        reaper.SetMediaTrackInfo_Value(drone, 'I_FOLDERDEPTH', -1)
        if args[1] == '1' then
          ci.add_item(narrator, args[2], 0, 8)
          ci.add_item(veyra, args[3], 0, 8)
          ci.add_item(flat, args[4], 0, 8)
        end
        ci.save_and_reload(ci.rpp)
        local out = {}
        for _, name in ipairs({ 'Chapter 3', 'Narrator', 'Veyra', 'Drone', 'Chapter 4' }) do
          out[name] = reaper.GetTrackGUID(ci.track_by_name(name))
        end
        return out
        """,
        "1" if audio else "0",
        env.media_path("tone_a"),
        env.media_path("tone_b"),
        env.media_path("tone_c"),
    )


def structure(env: Env) -> list[dict]:
    """Every track's name, I_FOLDERDEPTH, GetTrackDepth, parent name, I_RECARM, I_RECMODE and I_RECINPUT, in order."""
    return env.lua(
        """
        local out = {}
        for i = 0, reaper.CountTracks(0) - 1 do
          local t = reaper.GetTrack(0, i)
          local _, name = reaper.GetTrackName(t)
          local parent = reaper.GetParentTrack(t)
          out[#out + 1] = {
            name = name,
            delta = math.floor(reaper.GetMediaTrackInfo_Value(t, 'I_FOLDERDEPTH')),
            depth = reaper.GetTrackDepth(t),
            parent = parent and select(2, reaper.GetTrackName(parent)) or '',
            arm = math.floor(reaper.GetMediaTrackInfo_Value(t, 'I_RECARM')),
            mode = math.floor(reaper.GetMediaTrackInfo_Value(t, 'I_RECMODE')),
            input = math.floor(reaper.GetMediaTrackInfo_Value(t, 'I_RECINPUT')),
          }
        end
        return out
        """
    )


def isbus_lines(env: Env) -> list[str]:
    """The ISBUS line of every <TRACK> in the saved .rpp, in order: what REAPER itself wrote."""
    return env.lua(
        """
        reaper.Main_SaveProjectEx(0, ci.rpp, 0)
        local handle = assert(io.open(ci.rpp, 'rb'))
        local text = handle:read('a')
        handle:close()
        local out = {}
        for line in text:gmatch('[^\\r\\n]+') do
          local isbus = line:match('^%s*(ISBUS .-)%s*$')
          if isbus then out[#out + 1] = isbus end
        end
        return out
        """
    )


def arm_only_by_hand(env: Env, name: str) -> None:
    env.lua(
        """
        for i = 0, reaper.CountTracks(0) - 1 do
          local t = reaper.GetTrack(0, i)
          reaper.SetMediaTrackInfo_Value(t, 'I_RECARM', select(2, reaper.GetTrackName(t)) == args[1] and 1 or 0)
        end
        return true
        """,
        name,
    )


def recording(env: Env) -> bool:
    return play_state(env) & 4 == 4


def position(env: Env) -> float:
    return env.lua("return reaper.GetPlayPosition()")


def settled_items(env: Env, count: int) -> list[dict]:
    """Every item once at least `count` exist and each take has its file (REAPER makes a recording an item a moment after the stop)."""

    def ready():
        items = env.snapshot()["items"]
        return items if len(items) >= count and all(t["file"] for i in items for t in i["takes"]) else None

    return env.wait_for(ready, what=f"{count} items, each take with its file")


def per_track(items: list[dict]) -> dict[str, list[tuple[float, float, int]]]:
    out: dict[str, list[tuple[float, float, int]]] = {}
    for item in items:
        out.setdefault(item["track"], []).append((round(item["position"], 3), round(item["length"], 3), len(item["takes"])))
    return out


# -- folder structure ---------------------------------------------------------------------------------------------------------


@scenario(
    "booth_voices",
    "(snippet) I_FOLDERDEPTH, GetTrackDepth, GetParentTrack, I_RECARM, I_RECMODE, I_RECINPUT",
    "voices phase 0: a folder and three children survive save and reload; what REAPER writes as ISBUS and reads back as depth, arm, record mode and input",
)
def folder_depths(env: Env) -> str:
    folder_book(env)
    rows = structure(env)
    shape = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in rows]
    assert shape == [
        ("Chapter 3", 1, 0, ""),
        ("Narrator", 0, 1, "Chapter 3"),
        ("Veyra", 0, 1, "Chapter 3"),
        ("Drone", -1, 1, "Chapter 3"),
        ("Chapter 4", 0, 0, ""),
    ], shape
    lines = isbus_lines(env)
    assert len(lines) == 5, lines
    assert all(r["arm"] == 0 for r in rows), f"a fresh track is armed: {rows}"
    modes = sorted({r["mode"] for r in rows})
    inputs = sorted({r["input"] for r in rows})
    return f"ISBUS per track {lines}; I_FOLDERDEPTH 1,0,0,-1,0, GetTrackDepth 0,1,1,1,0, parent Chapter 3 for the three; I_RECMODE {modes}, I_RECINPUT {inputs} on every new track"


@scenario(
    "booth_voices",
    "(snippet) InsertTrackAtIndex, I_FOLDERDEPTH",
    "voices phase 0: a voice added as the new last child of a folder that is itself the last child of an outer folder; both folders still close",
)
def folder_add_last_child(env: Env) -> str:
    env.lua(
        """
        local book = ci.add_track('Book')
        local chapter = ci.add_track('Chapter 3')
        local narrator = ci.add_track('Narrator')
        ci.add_track('After')
        reaper.SetMediaTrackInfo_Value(book, 'I_FOLDERDEPTH', 1)
        reaper.SetMediaTrackInfo_Value(chapter, 'I_FOLDERDEPTH', 1)
        reaper.SetMediaTrackInfo_Value(narrator, 'I_FOLDERDEPTH', -2)
        ci.save_and_reload(ci.rpp)
        -- The rule the nested track_create would follow: insert after the folder's last child, move that child's closing delta to the new track.
        local last = ci.track_by_name('Narrator')
        local index = math.floor(reaper.GetMediaTrackInfo_Value(last, 'IP_TRACKNUMBER'))  -- 1-based, so this is the slot after it
        local closing = reaper.GetMediaTrackInfo_Value(last, 'I_FOLDERDEPTH')
        reaper.InsertTrackAtIndex(index, true)
        local added = reaper.GetTrack(0, index)
        reaper.GetSetMediaTrackInfo_String(added, 'P_NAME', 'Veyra', true)
        reaper.SetMediaTrackInfo_Value(last, 'I_FOLDERDEPTH', 0)
        reaper.SetMediaTrackInfo_Value(added, 'I_FOLDERDEPTH', closing)
        reaper.SetMediaTrackInfo_Value(added, 'I_RECINPUT', reaper.GetMediaTrackInfo_Value(last, 'I_RECINPUT'))
        reaper.SetMediaTrackInfo_Value(added, 'I_RECMODE', reaper.GetMediaTrackInfo_Value(last, 'I_RECMODE'))
        ci.save_and_reload(ci.rpp)
        return true
        """
    )
    rows = structure(env)
    shape = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in rows]
    assert shape == [
        ("Book", 1, 0, ""),
        ("Chapter 3", 1, 1, "Book"),
        ("Narrator", 0, 2, "Chapter 3"),
        ("Veyra", -2, 2, "Chapter 3"),
        ("After", 0, 0, ""),
    ], shape
    # InsertTrackAtIndex(i, true) inside a folder: does REAPER itself touch the neighbours' deltas? Read before the fix-up in a second build.
    raw = env.lua(
        """
        local a = ci.add_track('X folder')
        local b = ci.add_track('X last')
        reaper.SetMediaTrackInfo_Value(a, 'I_FOLDERDEPTH', 1)
        reaper.SetMediaTrackInfo_Value(b, 'I_FOLDERDEPTH', -1)
        local at = math.floor(reaper.GetMediaTrackInfo_Value(b, 'IP_TRACKNUMBER'))
        reaper.InsertTrackAtIndex(at, true)
        local c = reaper.GetTrack(0, at)
        return { last = reaper.GetMediaTrackInfo_Value(b, 'I_FOLDERDEPTH'), added = reaper.GetMediaTrackInfo_Value(c, 'I_FOLDERDEPTH'),
                 added_depth = reaper.GetTrackDepth(c) }
        """
    )
    return (
        f"after the move: {[(r['name'], r['delta']) for r in rows]}, depths {[r['depth'] for r in rows]}; ISBUS {isbus_lines(env)}; "
        f"a bare InsertTrackAtIndex after a closing child leaves that child at {raw['last']:g} and the new track at {raw['added']:g} "
        f"(depth {raw['added_depth']}), so the app moves the closing delta itself"
    )


# -- recording on a child -----------------------------------------------------------------------------------------------------


@scenario(
    "booth_voices",
    "go_to, read_place",
    "#3427: go_to a chapter folder selects the folder and its voices and no other track; read_place reads the folder back; go_to a voice selects only it",
)
def go_to_a_folder_selects_its_voices(env: Env) -> str:
    g = folder_book(env)

    def selected() -> dict:
        return env.lua(
            """
            local out = {}
            for i = 0, reaper.CountTracks(0) - 1 do
              local t = reaper.GetTrack(0, i)
              out[select(2, reaper.GetTrackName(t))] = math.floor(reaper.GetMediaTrackInfo_Value(t, 'I_SELECTED'))
            end
            return out
            """
        )

    env.ok("go_to", g["Chapter 3"], "end", "", until="PLACE_SET")
    folder = selected()
    assert folder == {"Chapter 3": 1, "Narrator": 1, "Veyra": 1, "Drone": 1, "Chapter 4": 0}, folder
    place = env.ok("read_place", until="PLACE")
    assert place[2].upper() == g["Chapter 3"].upper() and place[3] == "4", place
    env.ok("go_to", g["Veyra"], "at", "1.5", until="PLACE_SET")
    voice = selected()
    assert voice == {"Chapter 3": 0, "Narrator": 0, "Veyra": 1, "Drone": 0, "Chapter 4": 0}, voice
    return f"folder selection {folder}; read_place {place[2:4]}; a voice alone {voice}"


@scenario(
    "booth_voices",
    "chapter_track_state",
    "#3429: chapter_track_state names the armed tracks (armedGuids) for the Booth to follow, as REAPER arms one, two and none",
)
def state_names_the_armed_tracks(env: Env) -> str:
    g = folder_book(env)

    def armed_guids() -> list[str]:
        row = env.ok("chapter_track_state", g["Chapter 3"], "none", until="TRACK_STATE")
        assert len(row) > 15, f"a TRACK_STATE row of {len(row)} fields has no armedGuids: {row}"
        return [guid.upper() for guid in row[15].split()]

    arm_only_by_hand(env, "Veyra")
    one = armed_guids()
    assert one == [g["Veyra"].upper()], (one, g["Veyra"])
    env.lua(
        """
        for i = 0, reaper.CountTracks(0) - 1 do
          local t = reaper.GetTrack(0, i)
          local _, name = reaper.GetTrackName(t)
          reaper.SetMediaTrackInfo_Value(t, 'I_RECARM', (name == 'Veyra' or name == 'Drone') and 1 or 0)
        end
        return true
        """
    )
    two = armed_guids()
    assert sorted(two) == sorted([g["Veyra"].upper(), g["Drone"].upper()]), (two, g)
    env.lua(
        """
        for i = 0, reaper.CountTracks(0) - 1 do
          reaper.SetMediaTrackInfo_Value(reaper.GetTrack(0, i), 'I_RECARM', 0)
        end
        return true
        """
    )
    none = armed_guids()
    assert none == [], none
    return f"one armed {one}; two armed {two}; none armed {none}"


@scenario(
    "booth_voices",
    "arm_lane, record_start, record_stop",
    "#3429: arm_lane arms the chosen voice and disarms the rest while stopped, and the arm stays after a take (nothing is put back)",
    needs_audio=True,
)
def arm_lane_keeps_the_choice(env: Env) -> str:
    g = folder_book(env)
    arm_only_by_hand(env, "Narrator")
    armed = env.ok("arm_lane", g["Veyra"], until="ARMED")
    assert armed[2] == g["Veyra"], armed
    after = {r["name"]: r["arm"] for r in structure(env)}
    assert after == {"Chapter 3": 0, "Narrator": 0, "Veyra": 1, "Drone": 0, "Chapter 4": 0}, after
    again = env.ok("arm_lane", g["Veyra"], until="ARMED")
    assert again[4] == "0", f"a second arm_lane for the armed voice must change nothing: {again}"
    env.lua("reaper.SetEditCurPos(2, false, false) return true")
    env.ok("record_start", g["Veyra"], until="RECORD_STARTED")
    env.wait_for(lambda: position(env) > 3.2, timeout=8, what="the take to run over a second")
    env.ok("record_stop", until="RECORD_STOPPED")
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    kept = {r["name"]: r["arm"] for r in structure(env)}
    assert kept == after, f"the arms after the take {kept} differ from the Booth's choice {after}"
    return f"arms after arm_lane {after}; after a take {kept}"


@scenario(
    "booth_voices",
    "arm_only, record_start, record_stop",
    "voices phase 0: arm_only on a child inside a folder; the folder stays unarmed and records nothing; the take is one item on that child",
    needs_audio=True,
)
def record_on_child(env: Env) -> str:
    g = folder_book(env)
    env.lua("reaper.SetEditCurPos(2, false, false) return true")
    armed = env.ok("arm_only", g["Veyra"], until="ARMED")
    assert armed[2] == g["Veyra"], armed
    arms = {r["name"]: r["arm"] for r in structure(env)}
    assert arms == {"Chapter 3": 0, "Narrator": 0, "Veyra": 1, "Drone": 0, "Chapter 4": 0}, arms
    env.ok("record_start", g["Veyra"], until="RECORD_STARTED")
    env.wait_for(lambda: position(env) > 3.2, timeout=8, what="the take to run over a second")
    during = {r["name"]: r["arm"] for r in structure(env)}
    stopped = env.ok("record_stop", until="RECORD_STOPPED")
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    tracks = per_track(settled_items(env, 1))
    assert list(tracks) == ["Veyra"] and len(tracks["Veyra"]) == 1, f"items per track {tracks}"
    near(tracks["Veyra"][0][0], 2.0, 0.05, "the take starts at the cursor")
    assert during["Chapter 3"] == 0, f"the folder was armed during the take: {during}"
    return f"arms during the take {during}; items {tracks}; record_stop restored/kept/undo points {stopped[2:5]}"


@scenario(
    "booth_voices",
    "arm_only, record_start, record_stop",
    "voices phase 0: two takes on two children from the same cursor are two items, one per child, and neither splits the other",
    needs_audio=True,
)
def two_children_same_cursor(env: Env) -> str:
    g = folder_book(env)
    env.lua("reaper.SetEditCurPos(2, false, false) return true")
    guarded = None
    for count, voice in enumerate(("Narrator", "Veyra"), start=1):
        env.ok("arm_only", g[voice], until="ARMED")
        env.ok("record_start", g[voice], until="RECORD_STARTED")
        env.wait_for(lambda: position(env) > 3.2, timeout=8, what=f"{voice}'s take to run over a second")
        env.ok("record_stop", until="RECORD_STOPPED")
        env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
        settled_items(env, count)
        if count == 1:
            # Back to the take's start through the product's set_cursor at once. The bridge's stop guard (guard_stop, 15 defer cycles)
            # used to read that as REAPER's own seek and put it back at the stop; set_cursor now ends the guard (section 6b).
            env.ok("set_cursor", "2", until="CURSOR_SET")
            time.sleep(0.8)
            guarded = round(env.snapshot()["cursor"], 3)
            near(guarded, 2.0, 1e-6, "set_cursor sent at once after the stop holds")
    tracks = per_track(settled_items(env, 2))
    assert set(tracks) == {"Narrator", "Veyra"}, tracks
    assert all(len(rows) == 1 and rows[0][2] == 1 for rows in tracks.values()), f"a take split or stacked: {tracks}"
    near(tracks["Narrator"][0][0], tracks["Veyra"][0][0], 0.01, "both takes start at the same cursor")
    return f"items {tracks}: one item, one take on each child, nothing on the folder. set_cursor to the take's start right after the stop held at {guarded} s"


# -- switching voice -----------------------------------------------------------------------------------------------------------

SWITCH = """
-- stop, disarm the old voice, arm the new one, record again from where the old take was: the switch_record sequence, timed inside REAPER.
local old, new = ci.track_by_name(args[1]), ci.track_by_name(args[2])
local function rec() return math.floor(reaper.GetPlayState() / 4) % 2 == 1 end
local s = { cycles = 0 }
ci.switch = s
local t0 = reaper.time_precise()
s.at = reaper.GetPlayPosition()
reaper.OnStopButton()
s.recording_after_stop = rec()
s.play_state_after_stop = reaper.GetPlayState()
reaper.SetMediaTrackInfo_Value(old, 'I_RECARM', 0)
reaper.SetMediaTrackInfo_Value(new, 'I_RECARM', 1)
reaper.SetEditCurPos(s.at, false, false)
reaper.CSurf_OnRecord()
s.recording_after_record = rec()
s.call_ms = (reaper.time_precise() - t0) * 1000
local function tick()
  s.cycles = s.cycles + 1
  local now = (reaper.time_precise() - t0) * 1000
  if not s.recording_ms and rec() then s.recording_ms = now end
  if s.recording_ms and reaper.GetPlayPosition() > s.at + 0.001 then
    s.moving_ms, s.position = now, reaper.GetPlayPosition()
    return
  end
  if s.cycles < 300 then reaper.defer(tick) else s.gave_up = true end
end
reaper.defer(tick)
return true
"""


@scenario(
    "booth_voices",
    "(snippet) OnStopButton, I_RECARM, SetEditCurPos, CSurf_OnRecord",
    "voices phase 0: a switch inside REAPER (stop, disarm old, arm new, record from the stop) times the gap and leaves two abutting items",
    needs_audio=True,
)
def switch_in_reaper(env: Env) -> str:
    folder_book(env)
    arm_only_by_hand(env, "Narrator")
    env.lua("reaper.SetEditCurPos(1, false, false) reaper.CSurf_OnRecord() return true")
    env.wait_for(lambda: recording(env), what="recording to start")
    env.wait_for(lambda: position(env) > 2.5, timeout=8, what="the first take to run")
    undo_before = env.lua("return reaper.Undo_CanUndo2(0) or ''")
    env.lua(SWITCH, "Narrator", "Veyra")
    s = env.wait_for(
        lambda: (v := env.lua("return ci.switch")) and (v.get("moving_ms") or v.get("gave_up")) and v, timeout=10, what="the switch to record again"
    )
    assert not s.get("gave_up"), f"REAPER did not record again: {s}"
    env.wait_for(lambda: position(env) > s["at"] + 1.2, timeout=8, what="the second take to run")
    stop_by_hand(env)
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    items = settled_items(env, 2)
    tracks = per_track(items)
    assert set(tracks) == {"Narrator", "Veyra"}, tracks
    first, second = tracks["Narrator"][0], tracks["Veyra"][0]
    seam = second[0] - (first[0] + first[1])
    return (
        f"stop then record: recording again {s['recording_ms']:.1f} ms after the stop, the play position moving at {s['moving_ms']:.1f} ms "
        f"({s['cycles']} defer cycles; the calls themselves {s['call_ms']:.1f} ms; recording right after OnStopButton {s['recording_after_stop']}, "
        f"play state {s['play_state_after_stop']}; recording right after CSurf_OnRecord {s['recording_after_record']}). "
        f"Items {tracks}; seam on the timeline {seam * 1000:+.0f} ms. Undo before the switch {undo_before!r}"
    )


@scenario(
    "booth_voices",
    "record_stop, arm_only, record_start",
    "voices phase 0: the same switch through the bridge (record_stop, arm_only, record_start) as the app would send it, timed from the driver",
    needs_audio=True,
)
def switch_over_bridge(env: Env) -> str:
    g = folder_book(env)
    env.lua("reaper.SetEditCurPos(1, false, false) return true")
    env.ok("arm_only", g["Narrator"], until="ARMED")
    env.ok("record_start", g["Narrator"], until="RECORD_STARTED")
    env.wait_for(lambda: position(env) > 2.5, timeout=8, what="the first take to run")
    gaps = []
    for old, new in (("Narrator", "Veyra"), ("Veyra", "Drone"), ("Drone", "Narrator")):
        t0 = time.monotonic()
        stopped = env.ok("record_stop", until="RECORD_STOPPED")
        t1 = time.monotonic()
        env.ok("arm_only", g[new], until="ARMED")
        t2 = time.monotonic()
        started = env.ok("record_start", g[new], until="RECORD_STARTED")
        t3 = time.monotonic()
        gaps.append((old, new, (t1 - t0) * 1000, (t2 - t1) * 1000, (t3 - t2) * 1000, stopped[4], float(started[3])))
        here = float(started[3])
        env.wait_for(lambda h=here: position(env) > h + 1.2, timeout=8, what=f"{new}'s take to run")
    env.ok("record_stop", until="RECORD_STOPPED")
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    items = sorted(settled_items(env, 4), key=lambda i: i["position"])
    order = [(i["track"], round(i["position"], 3), round(i["length"], 3)) for i in items]
    seams = [round((b["position"] - (a["position"] + a["length"])) * 1000) for a, b in itertools.pairwise(items)]
    totals = [round(g_[2] + g_[3] + g_[4]) for g_ in gaps]
    undo = env.lua("return reaper.Undo_CanUndo2(0) or ''")
    rows = "; ".join(f"{o}->{n}: stop {a:.0f} + arm {b:.0f} + start {c:.0f} ms, undo points {p}, started at {at:.3f}" for o, n, a, b, c, p, at in gaps)
    return f"{rows}. Total per switch {totals} ms (driver round trips included). Items in time order {order}; seams {seams} ms. Last undo {undo!r}"


@scenario(
    "booth_voices",
    "(snippet) I_RECARM during recording",
    "voices phase 0: a live arm switch during a take (disarm the recording child, arm another); what REAPER does with the take in progress",
    needs_audio=True,
)
def live_arm_switch(env: Env) -> str:
    folder_book(env)
    arm_only_by_hand(env, "Narrator")
    env.lua("reaper.SetEditCurPos(1, false, false) reaper.CSurf_OnRecord() return true")
    env.wait_for(lambda: recording(env), what="recording to start")
    env.wait_for(lambda: position(env) > 2.5, timeout=8, what="the first part to run")
    at = env.lua(
        """
        local at = reaper.GetPlayPosition()
        reaper.SetMediaTrackInfo_Value(ci.track_by_name('Narrator'), 'I_RECARM', 0)
        reaper.SetMediaTrackInfo_Value(ci.track_by_name('Veyra'), 'I_RECARM', 1)
        return at
        """
    )
    time.sleep(0.3)
    still = recording(env)
    env.wait_for(lambda: position(env) > at + 1.5, timeout=8, what="the take to run on after the switch")
    stop_at = position(env)
    stop_by_hand(env)
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    tracks = per_track(settled_items(env, 2))
    undo = env.lua("return reaper.Undo_CanUndo2(0) or ''")
    env.lua("reaper.Undo_DoUndo2(0) return true")
    after_undo = per_track(env.snapshot()["items"])
    return (
        f"switched at {at:.3f} s (heard position), stopped at {stop_at:.3f} s; still recording after the switch: {still}; items {tracks}; "
        f"undo {undo!r}, one Undo left {after_undo}"
    )


@scenario(
    "booth_voices",
    "switch_voice",
    "voices phase 4: switch_voice over the bridge moves a take from one child to another while REAPER records; one undo point, the arms put back",
    needs_audio=True,
)
def switch_voice_bridge(env: Env) -> str:
    g = folder_book(env)
    env.lua("reaper.SetEditCurPos(1, false, false) return true")
    env.ok("arm_only", g["Narrator"], until="ARMED")
    env.ok("record_start", g["Narrator"], until="RECORD_STARTED")
    env.wait_for(lambda: position(env) > 2.5, timeout=8, what="the Narrator's part to run")
    t0 = time.monotonic()
    switched = env.ok("switch_voice", g["Veyra"], until="VOICE_SWITCHED")
    call_ms = (time.monotonic() - t0) * 1000
    at = float(switched[3])
    assert switched[2] == g["Veyra"], f"switched to {switched}"
    assert recording(env), "REAPER stopped recording on the switch"
    armed = env.lua(
        "return { reaper.GetMediaTrackInfo_Value(ci.track_by_name('Narrator'), 'I_RECARM'), reaper.GetMediaTrackInfo_Value(ci.track_by_name('Veyra'), 'I_RECARM') }"
    )
    assert armed == [0, 1], f"arms during the take {armed}"
    env.wait_for(lambda: position(env) > at + 1.5, timeout=8, what="Veyra's part to run")
    stopped = env.ok("record_stop", until="RECORD_STOPPED")
    assert stopped[4] == "1", f"undo points {stopped[4]}: the arm writes of the switch must not count, or record_take undoes too much"
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    tracks = per_track(settled_items(env, 2))
    assert set(tracks) == {"Narrator", "Veyra"} and all(len(rows) == 1 for rows in tracks.values()), tracks
    narrator_end = tracks["Narrator"][0][0] + tracks["Narrator"][0][1]
    veyra_start, veyra_end = tracks["Veyra"][0][0], tracks["Veyra"][0][0] + tracks["Veyra"][0][1]
    near(narrator_end, at, 0.1, "the Narrator's item ends at the switch")
    assert veyra_start >= narrator_end - 1e-3, f"the voices overlap: {tracks}"
    cursor = env.snapshot()["cursor"]
    near(cursor, veyra_end, 0.01, "the cursor at the end of the last voice's item")
    arms_after = env.lua(
        "local out = {} for i = 0, reaper.CountTracks(0) - 1 do out[#out + 1] = reaper.GetMediaTrackInfo_Value(reaper.GetTrack(0, i), 'I_RECARM') end return out"
    )
    assert not any(arms_after), f"arms after the stop {arms_after}: the narrator had none armed"
    undo = env.lua("return reaper.Undo_CanUndo2(0) or ''")
    env.lua("reaper.Undo_DoUndo2(0) return true")
    after_undo = per_track(env.snapshot()["items"])
    assert after_undo == {}, f"one Undo left {after_undo}"
    return (
        f"switched at {at:.3f} s in {call_ms:.0f} ms (driver round trip), REAPER kept recording; undo points {stopped[4]}; items {tracks}; "
        f"gap {(veyra_start - narrator_end) * 1000:.0f} ms; cursor {cursor:.3f} s; arms put back {arms_after}; undo {undo!r}, one Undo took both"
    )


@scenario(
    "booth_voices",
    "(snippet) I_RECARM during recording",
    "voices phase 0: a live switch that arms the new child first and disarms the old one 100 ms later; overlap instead of a hole",
    needs_audio=True,
)
def live_arm_overlap(env: Env) -> str:
    folder_book(env)
    arm_only_by_hand(env, "Narrator")
    env.lua("reaper.SetEditCurPos(1, false, false) reaper.CSurf_OnRecord() return true")
    env.wait_for(lambda: recording(env), what="recording to start")
    env.wait_for(lambda: position(env) > 2.5, timeout=8, what="the first part to run")
    env.lua(
        """
        local s = { at = reaper.GetPlayPosition(), processed = reaper.GetPlayPosition2() }
        ci.overlap = s
        local t0 = reaper.time_precise()
        reaper.SetMediaTrackInfo_Value(ci.track_by_name('Veyra'), 'I_RECARM', 1)
        local function tick()
          if reaper.time_precise() - t0 >= 0.1 then
            reaper.SetMediaTrackInfo_Value(ci.track_by_name('Narrator'), 'I_RECARM', 0)
            s.disarmed_at = reaper.GetPlayPosition()
            return
          end
          reaper.defer(tick)
        end
        reaper.defer(tick)
        return true
        """
    )
    s = env.wait_for(lambda: (v := env.lua("return ci.overlap")) and v.get("disarmed_at") and v, what="the delayed disarm")
    env.wait_for(lambda: position(env) > s["at"] + 1.5, timeout=8, what="the take to run on")
    stop_by_hand(env)
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    items = settled_items(env, 2)
    tracks = per_track(items)
    old = next(i for i in items if i["track"] == "Narrator")
    new = next(i for i in items if i["track"] == "Veyra")
    overlap = old["position"] + old["length"] - new["position"]
    return (
        f"armed Veyra at {s['at']:.3f} s heard ({s['processed']:.3f} s processed), disarmed Narrator at {s['disarmed_at']:.3f} s heard; "
        f"items {tracks}; overlap {overlap * 1000:+.0f} ms"
    )


@scenario(
    "booth_voices",
    "(snippet) I_RECARM during recording",
    "voices phase 0: arming a second child during a take without disarming the first; whether REAPER starts recording it and from where",
    needs_audio=True,
)
def live_arm_add(env: Env) -> str:
    folder_book(env)
    arm_only_by_hand(env, "Narrator")
    env.lua("reaper.SetEditCurPos(1, false, false) reaper.CSurf_OnRecord() return true")
    env.wait_for(lambda: recording(env), what="recording to start")
    env.wait_for(lambda: position(env) > 2.5, timeout=8, what="the first part to run")
    at = env.lua("local at = reaper.GetPlayPosition() reaper.SetMediaTrackInfo_Value(ci.track_by_name('Veyra'), 'I_RECARM', 1) return at")
    env.wait_for(lambda: position(env) > at + 1.5, timeout=8, what="the take to run on")
    stop_at = position(env)
    stop_by_hand(env)
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    tracks = per_track(settled_items(env, 2))
    return f"armed Veyra at {at:.3f} s, stopped at {stop_at:.3f} s; items {tracks}"


@scenario(
    "booth_voices",
    "arm_only, record_start, record_stop, (snippet) Undo_DoUndo2",
    "voices phase 0: Undo after takes on two children; each take is its own point, Undo takes the last voice's item only, arms and folder depths survive",
    needs_audio=True,
)
def undo_after_switch(env: Env) -> str:
    g = folder_book(env)
    env.lua("reaper.SetEditCurPos(1, false, false) return true")
    labels = []
    for voice in ("Narrator", "Veyra"):
        env.ok("arm_only", g[voice], until="ARMED")
        env.ok("record_start", g[voice], until="RECORD_STARTED")
        until = 3.2 if voice == "Veyra" else 2.2
        env.wait_for(lambda until=until: position(env) > until, timeout=8, what=f"{voice}'s take")
        env.ok("record_stop", until="RECORD_STOPPED")
        env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
        labels.append(env.lua("return reaper.Undo_CanUndo2(0) or ''"))
    settled_items(env, 2)
    before = structure(env)
    one = env.lua("local l = reaper.Undo_CanUndo2(0) or '' reaper.Undo_DoUndo2(0) return l")
    after_one = per_track(env.snapshot()["items"])
    after = structure(env)
    assert [(r["name"], r["delta"]) for r in after] == [(r["name"], r["delta"]) for r in before], "Undo changed the folder structure"
    assert "Veyra" not in after_one and len(after_one.get("Narrator", [])) == 1, f"after one Undo {after_one}"
    two = env.lua("local l = reaper.Undo_CanUndo2(0) or '' reaper.Undo_DoUndo2(0) return l")
    after_two = per_track(env.snapshot()["items"])
    arms = {r["name"]: r["arm"] for r in structure(env)}
    return f"undo labels after each take {labels}; Undo 1 ({one!r}) left {after_one}; Undo 2 ({two!r}) left {after_two}; arms after both {arms}; folder depths unchanged"


# -- FX on a child and on the folder -------------------------------------------------------------------------------------------


@scenario(
    "booth_voices",
    "apply_fx_chain",
    "voices phase 0: apply_fx_chain on a child changes that child's items in the mix only; on the folder it changes every child's",
)
def fx_child_and_folder(env: Env) -> str:
    from scenarios_session import make_chains

    g = folder_book(env, audio=True)
    env.lua("reaper.SetMediaTrackInfo_Value(ci.track_by_name('Chapter 4'), 'B_MUTE', 1) return true")
    make_chains(env)
    a0, b0 = mix_tones(env, "voices_dry")
    env.ok("apply_fx_chain", g["Veyra"], "Voice/Quiet.RfxChain", until="FX_CHAIN_APPLIED")
    a1, b1 = mix_tones(env, "voices_child_fx")
    env.ok("apply_fx_chain", g["Chapter 3"], "Voice/Quiet.RfxChain", until="FX_CHAIN_APPLIED")
    a2, b2 = mix_tones(env, "voices_folder_fx")
    from scenario import db

    d_child_a, d_child_b = db(a1 / a0), db(b1 / b0)
    d_folder_a, d_folder_b = db(a2 / a0), db(b2 / b0)
    near(d_child_a, 0.0, 0.5, "Narrator after a chain on Veyra (dB)")
    near(d_child_b, -12.0, 0.5, "Veyra after its own -12 dB chain (dB)")
    near(d_folder_a, -12.0, 0.5, "Narrator after the folder's -12 dB chain (dB)")
    near(d_folder_b, -24.0, 0.5, "Veyra after its chain and the folder's (dB)")
    return (
        f"chain on Veyra: Narrator {d_child_a:+.1f} dB, Veyra {d_child_b:+.1f} dB; then on the folder too: Narrator {d_folder_a:+.1f} dB, "
        f"Veyra {d_folder_b:+.1f} dB (rendered master mix, -12 dB JS Volume Adjustment chain)"
    )


# -- Editing play and the track state with items on children only --------------------------------------------------------------


@scenario(
    "booth_voices",
    "play_range, chapter_track_state",
    "voices phase 2: a folder whose items are all on its children: chapter_track_state with children lists both children's items with their tracks, "
    "the one-track read still lists none, and play_range naming the folder plays both children and not the next chapter",
    needs_audio=True,
)
def folder_reads(env: Env) -> str:
    g = folder_book(env, audio=True)
    plain = env.send("chapter_track_state", g["Chapter 3"], until={"TRACK_STATE_END", "TRACK_STALE"})
    assert plain[-1][0] == "TRACK_STATE_END" and plain[-1][2:4] == ["0", "0"], f"one-track read of the folder {plain}"
    union = env.send("chapter_track_state", g["Chapter 3"], "children", until={"TRACK_STATE_END", "TRACK_STALE"})
    rows = [(e[8].replace("\\", "/").rsplit("/", 1)[-1], e[10]) for e in union if e[0] == "TRACK_ITEM"]
    assert rows == [("tone_a.wav", g["Narrator"]), ("tone_b.wav", g["Veyra"])], f"children read {rows}"
    assert union[-1][2:4] == ["2", "2"], f"listed/total {union[-1][2:4]}"
    before = narrator_state(env)
    play_range(env, 0.5, 4.0, g["Chapter 3"])
    # One render: it takes the transport, so the bridge sees REAPER stop and puts the solos back before any second render.
    mix = env.render_mix("voices_folder_play", 1.0, 2.0)
    narrator, veyra, chapter4 = (mix.tone(0.0, 1.0, hz) for hz in (440.0, 660.0, 880.0))
    stop_by_hand(env)
    env.wait_for(lambda: narrator_state(env) == before, timeout=8, what="the tracks to be put back")
    assert narrator > 0.1 and veyra > 0.1, f"playing the folder: Narrator {narrator:.3f}, Veyra {veyra:.3f}"
    assert chapter4 < 0.02, f"Chapter 4 is audible while the folder plays: {chapter4:.3f}"
    return (
        f"one-track read of the folder 0 of 0; children read {len(rows)} items, each with its child's GUID; play_range on the folder: "
        f"Narrator {narrator:.2f}, Veyra {veyra:.2f}, Chapter 4 {chapter4:.3f} in the mix, tracks put back"
    )


@scenario(
    "booth_voices",
    "(snippet) I_SOLO on a folder",
    "voices phase 0: solo-in-place on the folder plays every child and silences the flat chapter after it (the candidate fix for Editing play)",
    needs_audio=True,
)
def folder_solo_plays_children(env: Env) -> str:
    folder_book(env, audio=True)
    env.lua(
        """
        for i = 0, reaper.CountTracks(0) - 1 do
          local t = reaper.GetTrack(0, i)
          reaper.SetMediaTrackInfo_Value(t, 'I_SOLO', select(2, reaper.GetTrackName(t)) == 'Chapter 3' and 2 or 0)
        end
        return true
        """
    )
    mix = env.render_mix("voices_folder_solo", 1.0, 2.0)
    a, b, c = (mix.tone(0.0, 1.0, hz) for hz in (440.0, 660.0, 880.0))
    env.lua("for i = 0, reaper.CountTracks(0) - 1 do reaper.SetMediaTrackInfo_Value(reaper.GetTrack(0, i), 'I_SOLO', 0) end return true")
    assert a > 0.1 and b > 0.1, f"a child is silent with the folder soloed: Narrator {a:.3f}, Veyra {b:.3f}"
    assert c < 0.02, f"Chapter 4 is audible with only the folder soloed: {c:.3f}"
    return f"folder soloed in place: Narrator {a:.2f}, Veyra {b:.2f}, Chapter 4 {c:.3f} in the rendered mix"


@scenario(
    "booth_voices",
    "track_create",
    "voices phase 3: track_create with a parent adds a voice as the folder's new last child; both folders still close after save and reload, "
    "and the voice records from the first child's input; a parent that is gone adds nothing",
)
def track_create_in_folder(env: Env) -> str:
    env.lua(
        """
        local book = ci.add_track('Book')
        local chapter = ci.add_track('Chapter 3')
        local narrator = ci.add_track('Narrator')
        ci.add_track('After')
        reaper.SetMediaTrackInfo_Value(book, 'I_FOLDERDEPTH', 1)
        reaper.SetMediaTrackInfo_Value(chapter, 'I_FOLDERDEPTH', 1)
        reaper.SetMediaTrackInfo_Value(narrator, 'I_FOLDERDEPTH', -2)
        reaper.SetMediaTrackInfo_Value(narrator, 'I_RECINPUT', 1024)
        ci.save_and_reload(ci.rpp)
        return true
        """
    )
    folder = env.lua("return reaper.GetTrackGUID(ci.track_by_name('Chapter 3'))")
    count = len(structure(env))
    created = env.ok("track_create", "Veyra", folder, until="TRACK_CREATED")
    assert created[3:5] == ["3", "Veyra"], f"created {created}"
    undo = env.lua("return reaper.Undo_CanUndo2(0) or ''")
    env.lua("ci.save_and_reload(ci.rpp) return true")
    rows = structure(env)
    shape = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in rows]
    assert shape == [
        ("Book", 1, 0, ""),
        ("Chapter 3", 1, 1, "Book"),
        ("Narrator", 0, 2, "Chapter 3"),
        ("Veyra", -2, 2, "Chapter 3"),
        ("After", 0, 0, ""),
    ], shape
    veyra = next(r for r in rows if r["name"] == "Veyra")
    assert veyra["input"] == 1024, f"Veyra records from input {veyra['input']}, not the narrator's 1024"
    stale = env.send("track_create", "Ghost", "{00000000-0000-4000-8000-0000000000DE}", until={"TRACK_CREATED", "TRACK_STALE"})
    assert stale[-1][0] == "TRACK_STALE" and len(structure(env)) == count + 1, f"stale parent answered {stale}"
    return f"created at index {created[3]}, undo {undo!r}; after save and reload {[(r['name'], r['delta']) for r in rows]}; ISBUS {isbus_lines(env)}; Veyra input {veyra['input']}; a gone parent answered TRACK_STALE and added nothing"


SIBLINGS_LAYOUTS = {
    # name: (tracks as (name, I_FOLDERDEPTH) in order, the parent to add to)
    "middle folder, 1 child": (
        [("Chapter 3", 1), ("Narrator", -1), ("Chapter 4", 1), ("C4 Narrator", 0), ("C4 Alice", -1), ("Chapter 5", 0)],
        "Chapter 3",
    ),
    "middle folder, 2 children": (
        [("Chapter 3", 1), ("Narrator", 0), ("Veyra", -1), ("Chapter 4", 1), ("C4 Narrator", -1), ("Chapter 5", 0)],
        "Chapter 3",
    ),
    "middle track, no children yet": (
        [("Chapter 3", 0), ("Chapter 4", 1), ("C4 Narrator", -1), ("Chapter 5", 0)],
        "Chapter 3",
    ),
    "last folder in the project": (
        [("Chapter 2", 0), ("Chapter 3", 1), ("Narrator", -1)],
        "Chapter 3",
    ),
    "inner folder closing two levels": (
        [("Book", 1), ("Chapter 3", 1), ("Narrator", -2), ("Chapter 4", 1), ("C4 Narrator", -1)],
        "Chapter 3",
    ),
}


def sibling_rows(env: Env, layout: list[tuple[str, int]]) -> None:
    env.lua(
        """
        for name, delta in args[1]:gmatch('([^;=]+)=([^;]+)') do
          local t = ci.add_track(name)
          reaper.SetMediaTrackInfo_Value(t, 'I_FOLDERDEPTH', tonumber(delta))
        end
        ci.save_and_reload(ci.rpp)
        return true
        """,
        ";".join(f"{name}={delta}" for name, delta in layout),
    )


def expected_after(layout: list[tuple[str, int]], parent: str, added: str) -> list[tuple[str, int]]:
    """The layout with `added` as `parent`'s new last direct child and every other track's parent unchanged."""
    depths, depth = [], 0
    for _, delta in layout:
        depths.append(depth)
        depth += delta
    p = next(i for i, (name, _) in enumerate(layout) if name == parent)
    last = p
    while last + 1 < len(layout) and depths[last + 1] > depths[p]:
        last += 1
    out = list(layout)
    closing = layout[last][1]
    out[last] = (layout[last][0], depths[p] + 1 - depths[last])
    out.insert(last + 1, (added, closing + depths[last] - depths[p] - 1))
    return out


def parents(rows: list[dict]) -> dict[str, str]:
    return {r["name"]: r["parent"] for r in rows}


@scenario(
    "booth_voices",
    "track_create",
    "voices fix: track_create with a parent among sibling chapter folders adds only to that folder; every other track keeps its parent and "
    "every I_FOLDERDEPTH is exact, for a middle folder with 0, 1 and 2 children, the last folder in the project and one closing two levels",
)
def track_create_among_sibling_folders(env: Env) -> str:
    seen = []
    for label, (layout, parent) in SIBLINGS_LAYOUTS.items():
        env.reset()
        sibling_rows(env, layout)
        before = structure(env)
        guid = env.lua("return reaper.GetTrackGUID(ci.track_by_name(args[1]))", parent)
        env.ok("track_create", "Added", guid, until="TRACK_CREATED")
        env.lua("ci.save_and_reload(ci.rpp) return true")
        after = structure(env)
        got = [(r["name"], r["delta"]) for r in after]
        want = expected_after(layout, parent, "Added")
        assert got == want, f"{label}: I_FOLDERDEPTH after {got}, want {want} (before {[(r['name'], r['delta']) for r in before]})"
        was, now = parents(before), parents(after)
        moved = {name: (was[name], now[name]) for name in was if was[name] != now[name]}
        assert not moved, f"{label}: tracks changed parent {moved}"
        assert now["Added"] == parent, f"{label}: the new track's parent is {now['Added']!r}, not {parent!r}"
        seen.append(f"{label}: {got}")
    return "; ".join(seen)


APPEND_LAYOUTS = {
    # name: (the layout, every track's I_FOLDERDEPTH after Chapter 9 is appended)
    "after a folder that closes on its last child": (
        [("Chapter 3", 1), ("Narrator", 0), ("Veyra", -1)],
        [("Chapter 3", 1), ("Narrator", 0), ("Veyra", -1), ("Chapter 9", 0)],
    ),
    "after an inner folder closing two levels": (
        [("Book", 1), ("Chapter 3", 1), ("Narrator", -2)],
        [("Book", 1), ("Chapter 3", 1), ("Narrator", -2), ("Chapter 9", 0)],
    ),
    # The owner's project (#2251): the last chapter folder was left open at the end, so every chapter the app added landed inside it.
    "after a folder left open at the end of the project": (
        [("Chapter 3", 1), ("Narrator", 0)],
        [("Chapter 3", 1), ("Narrator", -1), ("Chapter 9", 0)],
    ),
    "after two folders left open at the end": (
        [("Book", 1), ("Chapter 3", 1), ("Narrator", 0)],
        [("Book", 1), ("Chapter 3", 1), ("Narrator", -2), ("Chapter 9", 0)],
    ),
}


@scenario(
    "booth_voices",
    "track_create",
    "voices fix: track_create with no parent appends a chapter track at the top level after a folder; no folder swallows it and no track changes parent",
)
def track_create_appends_outside_folders(env: Env) -> str:
    seen = []
    for label, (layout, want) in APPEND_LAYOUTS.items():
        env.reset()
        sibling_rows(env, layout)
        before = structure(env)
        env.ok("track_create", "Chapter 9", until="TRACK_CREATED")
        env.lua("ci.save_and_reload(ci.rpp) return true")
        after = structure(env)
        got = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in after]
        seen.append(f"{label}: before {[(r['name'], r['delta']) for r in before]} after {got}")
        deltas = [(r["name"], r["delta"]) for r in after]
        assert deltas == want, f"{label}: I_FOLDERDEPTH after {deltas}, want {want}"
        added = next(r for r in after if r["name"] == "Chapter 9")
        assert added["parent"] == "" and added["depth"] == 0, f"{label}: the appended chapter sits inside {added['parent']!r}: {got}"
        was, now = parents(before), parents(after)
        moved = {name: (was[name], now[name]) for name in was if was[name] != now[name]}
        assert not moved, f"{label}: tracks changed parent {moved}"
    return "; ".join(seen)


# The owner's project (#2838): Chapter 3's folder was left open at the end, and the chapters the app added afterwards landed inside it.
OWNER_NESTED = [
    ("Chapter 1", 0),
    ("Chapter 2", 0),
    ("Chapter 3", 1),
    ("Narrator", 0),
    ("Veyra", 0),
    ("Chapter 4", 0),
    ("Chapter 5", 0),
    ("Chapter 6", 0),
]


@scenario(
    "booth_voices",
    "chapter_folders",
    "voices fix: chapter_folders on the owner's nested project previews the moves without writing, then moves Chapters 4 to 6 out of "
    "Chapter 3's folder by closing it on its last voice, in one undo point that one Undo takes back",
)
def chapter_folders_owner_project(env: Env) -> str:
    sibling_rows(env, OWNER_NESTED)
    guid = {name: env.lua("return reaper.GetTrackGUID(ci.track_by_name(args[1]))", name) for name, _ in OWNER_NESTED}
    chapters = ",".join(guid[f"Chapter {n}"] for n in range(1, 7))
    before = structure(env)
    preview = env.send("chapter_folders", "preview", chapters, "", until={"FOLDERS_PLANNED"})
    moves = [e for e in preview if e[0] == "FOLDER_MOVE"]
    assert [m[3] for m in moves] == ["Chapter 4", "Chapter 5", "Chapter 6"], f"preview moves {moves}"
    assert all(m[5] == "Chapter 3" and m[7] == "" for m in moves), f"preview moves {moves}"
    assert structure(env) == before, "the preview wrote something"
    expected = ",".join(guid[f"Chapter {n}"] for n in (4, 5, 6))
    stale = env.send("chapter_folders", "apply", chapters, guid["Chapter 4"], until={"FOLDERS_REPAIRED", "FOLDERS_STALE"})
    assert stale[-1][0] == "FOLDERS_STALE" and structure(env) == before, f"a stale apply answered {stale[-1]}"
    undo_before = env.lua("return reaper.Undo_CanUndo2(0) or ''")
    applied = env.send("chapter_folders", "apply", chapters, expected, until={"FOLDERS_REPAIRED", "FOLDERS_STALE"})
    assert applied[-1][0] == "FOLDERS_REPAIRED" and applied[-1][2] == "3", f"apply answered {applied[-1]}"
    undo = env.lua("return reaper.Undo_CanUndo2(0) or ''")
    # One Undo takes the whole move back (checked before any reload, which clears REAPER's undo history), and Redo puts it back.
    env.lua("reaper.Undo_DoUndo2(0) return true")
    undone = [(r["name"], r["delta"]) for r in structure(env)]
    assert undone == [(n, d) for n, d in OWNER_NESTED], f"one Undo left {undone}"
    env.lua("reaper.Undo_DoRedo2(0) return true")
    env.lua("ci.save_and_reload(ci.rpp) return true")
    after = structure(env)
    got = [(r["name"], r["delta"], r["parent"]) for r in after]
    assert got == [
        ("Chapter 1", 0, ""),
        ("Chapter 2", 0, ""),
        ("Chapter 3", 1, ""),
        ("Narrator", 0, "Chapter 3"),
        ("Veyra", -1, "Chapter 3"),
        ("Chapter 4", 0, ""),
        ("Chapter 5", 0, ""),
        ("Chapter 6", 0, ""),
    ], got
    return f"preview {[m[3] for m in moves]} wrote nothing; a stale apply wrote nothing; undo before {undo_before!r}, after {undo!r}; one Undo: {undone}, Redo then save and reload: {got}"


@scenario(
    "booth_voices",
    "chapter_folders",
    "voices fix: chapter_folders lifts a nested chapter that closed its folder inside a Book, giving the level back so the track after it stays in the Book",
)
def chapter_folders_inside_a_book(env: Env) -> str:
    layout = [("Book", 1), ("Chapter 3", 1), ("Narrator", 0), ("Chapter 4", -1), ("Outro", 0)]
    sibling_rows(env, layout)
    guid = {name: env.lua("return reaper.GetTrackGUID(ci.track_by_name(args[1]))", name) for name, _ in layout}
    before = parents(structure(env))
    applied = env.send("chapter_folders", "apply", f"{guid['Chapter 3']},{guid['Chapter 4']}", guid["Chapter 4"], until={"FOLDERS_REPAIRED", "FOLDERS_STALE"})
    assert applied[-1][0] == "FOLDERS_REPAIRED" and applied[-1][2] == "1", f"apply answered {applied[-1]}"
    env.lua("ci.save_and_reload(ci.rpp) return true")
    rows = structure(env)
    got = [(r["name"], r["delta"], r["parent"]) for r in rows]
    assert got == [
        ("Book", 1, ""),
        ("Chapter 3", 1, "Book"),
        ("Narrator", -1, "Chapter 3"),
        ("Chapter 4", 0, "Book"),
        ("Outro", 0, before["Outro"]),
    ], got
    return f"after save and reload {got}"


@scenario(
    "booth_voices",
    "track_create, (snippet) Undo_DoUndo2",
    "#2840 breaker B1: a plain track_create after a project whose last folder is left open closes that folder on its last track and adds the "
    "track at the top level; no other track changes parent, the same after save and reload, and one Undo restores the project",
)
def track_create_plain_after_open_folder(env: Env) -> str:
    env.lua(
        """
        local ch8 = ci.add_track('Ch 8')
        ci.add_track('Narrator')
        ci.add_track('Queen')
        reaper.SetMediaTrackInfo_Value(ch8, 'I_FOLDERDEPTH', 1)
        ci.save_and_reload(ci.rpp)
        return true
        """
    )
    before = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in structure(env)]
    assert before == [("Ch 8", 1, 0, ""), ("Narrator", 0, 1, "Ch 8"), ("Queen", 0, 1, "Ch 8")], before
    created = env.ok("track_create", "Chapter 9", until="TRACK_CREATED")
    assert created[3:5] == ["3", "Chapter 9"], f"created {created}"
    want = [("Ch 8", 1, 0, ""), ("Narrator", 0, 1, "Ch 8"), ("Queen", -1, 1, "Ch 8"), ("Chapter 9", 0, 0, "")]
    after = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in structure(env)]
    assert after == want, after
    undo = env.lua("return reaper.Undo_CanUndo2(0) or ''")
    env.lua("reaper.Undo_DoUndo2(0) return true")
    undone = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in structure(env)]
    assert undone == before, f"one Undo left {undone}"
    env.ok("track_create", "Chapter 9", until="TRACK_CREATED")
    env.lua("ci.save_and_reload(ci.rpp) return true")
    reloaded = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in structure(env)]
    assert reloaded == want, reloaded
    return f"after {[(n, d, depth, p) for n, d, depth, p in after]}; undo {undo!r} restored {[(n, d) for n, d, _, _ in undone]}; same after save and reload; ISBUS {isbus_lines(env)}"


@scenario(
    "booth_voices",
    "track_create, (snippet) Undo_DoUndo2",
    "#2840 part 2: track_create with a child name appends a chapter folder and its Narrator after a project whose last folder is left open; the "
    "open folder is closed on its last track, no other depth moves, both survive save and reload, and one Undo removes the folder, its child and "
    "the close",
)
def track_create_chapter_folder(env: Env) -> str:
    env.lua(
        """
        local ch7 = ci.add_track('Ch 7')
        ci.add_track('Narrator')
        local alice = ci.add_track('Alice')
        local ch8 = ci.add_track('Ch 8')
        ci.add_track('Narrator')
        ci.add_track('Queen')
        reaper.SetMediaTrackInfo_Value(ch7, 'I_FOLDERDEPTH', 1)
        reaper.SetMediaTrackInfo_Value(alice, 'I_FOLDERDEPTH', -1)
        reaper.SetMediaTrackInfo_Value(ch8, 'I_FOLDERDEPTH', 1)
        ci.save_and_reload(ci.rpp)
        return true
        """
    )
    before = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in structure(env)]
    # REAPER keeps the last folder open on a last track whose depth change leaves it open (#2251): Queen is inside Ch 8 with a 0 change.
    assert before == [
        ("Ch 7", 1, 0, ""),
        ("Narrator", 0, 1, "Ch 7"),
        ("Alice", -1, 1, "Ch 7"),
        ("Ch 8", 1, 0, ""),
        ("Narrator", 0, 1, "Ch 8"),
        ("Queen", 0, 1, "Ch 8"),
    ], before
    undo_before = env.lua("return reaper.Undo_CanUndo2(0) or ''")
    created = env.ok("track_create", "Chapter 9: The Mock Turtle's Story", "", "Narrator", until="TRACK_CREATED")
    assert created[3:5] == ["6", "Chapter 9: The Mock Turtle's Story"] and created[6:8] == ["7", "Narrator"], f"created {created}"
    undo = env.lua("return reaper.Undo_CanUndo2(0) or ''")
    assert undo.endswith(": add track"), f"undo point {undo!r}"
    after = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in structure(env)]
    want = [
        ("Ch 7", 1, 0, ""),
        ("Narrator", 0, 1, "Ch 7"),
        ("Alice", -1, 1, "Ch 7"),
        ("Ch 8", 1, 0, ""),
        ("Narrator", 0, 1, "Ch 8"),
        ("Queen", -1, 1, "Ch 8"),
        ("Chapter 9: The Mock Turtle's Story", 1, 0, ""),
        ("Narrator", -1, 1, "Chapter 9: The Mock Turtle's Story"),
    ]
    assert after == want, after
    env.lua("ci.save_and_reload(ci.rpp) return true")
    reloaded = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in structure(env)]
    assert reloaded == want, reloaded
    isbus = isbus_lines(env)
    # One Undo takes back the whole create: the two tracks and Queen's close. The reload above cleared the history, so make it again.
    env.lua(
        """
        local queen = ci.track_by_name('Queen')
        reaper.SetMediaTrackInfo_Value(queen, 'I_FOLDERDEPTH', 0)
        for i = reaper.CountTracks(0) - 1, 6, -1 do reaper.DeleteTrack(reaper.GetTrack(0, i)) end
        ci.save_and_reload(ci.rpp)
        return true
        """
    )
    assert [(r["name"], r["delta"]) for r in structure(env)] == [(n, d) for n, d, _, _ in before], "the reset project differs from the first"
    env.ok("track_create", "Chapter 9: The Mock Turtle's Story", "", "Narrator", until="TRACK_CREATED")
    env.lua("reaper.Undo_DoUndo2(0) return true")
    undone = [(r["name"], r["delta"], r["depth"], r["parent"]) for r in structure(env)]
    assert undone == before, f"one Undo left {undone}"
    return f"undo before {undo_before!r}, after {undo!r}; tracks after {[(n, d) for n, d, _, _ in after]}; same after save and reload; ISBUS {isbus}; one Undo restored {[(n, d) for n, d, _, _ in undone]}"


@scenario(
    "booth_voices",
    "record_stop, track_create",
    "voices phase 5 (#2839): a key with no track during a take. track_create is refused while REAPER records; the Booth stops the take with "
    "record_stop (the take is kept as an item on its voice) and only then adds the voice as the folder's last child, a second undo point: "
    "undoing it takes the new track and leaves the take",
    needs_audio=True,
)
def voice_added_after_stop(env: Env) -> str:
    g = folder_book(env)
    env.lua("reaper.SetEditCurPos(2, false, false) return true")
    env.ok("arm_only", g["Narrator"], until="ARMED")
    env.ok("record_start", g["Narrator"], until="RECORD_STARTED")
    env.wait_for(lambda: position(env) > 3.2, timeout=8, what="the take to run over a second")
    count = len(structure(env))
    refused = env.refused("track_create", "King of Hearts", g["Chapter 3"], until="TRACK_CREATED")
    assert "recording" in refused[2].lower() and len(structure(env)) == count, f"an add during the take answered {refused}"
    env.ok("record_stop", until="RECORD_STOPPED")
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    taken = per_track(settled_items(env, 1))
    assert list(taken) == ["Narrator"] and len(taken["Narrator"]) == 1, f"items per track after the stop {taken}"
    created = env.ok("track_create", "King of Hearts", g["Chapter 3"], until="TRACK_CREATED")
    assert created[3:5] == ["4", "King of Hearts"], f"created {created}"
    shape = [(r["name"], r["delta"], r["parent"]) for r in structure(env)]
    assert shape == [
        ("Chapter 3", 1, ""),
        ("Narrator", 0, "Chapter 3"),
        ("Veyra", 0, "Chapter 3"),
        ("Drone", 0, "Chapter 3"),
        ("King of Hearts", -1, "Chapter 3"),
        ("Chapter 4", 0, ""),
    ], shape
    assert per_track(env.snapshot()["items"]) == taken, "adding the voice moved or dropped the take"
    undo = env.lua("return reaper.Undo_CanUndo2(0) or ''")
    env.lua("reaper.Undo_DoUndo2(0) return true")
    after_undo = [r["name"] for r in structure(env)]
    assert after_undo == ["Chapter 3", "Narrator", "Veyra", "Drone", "Chapter 4"], after_undo
    kept = per_track(env.snapshot()["items"])
    assert kept == taken, f"undoing the add took the take too: {kept}"
    return f"refused during the take {refused[2]!r}; take {taken}; added {shape}; undo {undo!r} left {after_undo} and the take {kept}"


# -- Voice folders nested inside a chapter folder (#3232) ---------------------------------------------------------------------


@scenario(
    "booth_voices",
    "tracks_read, chapter_track_state",
    "#3232: a chapter folder whose voice is itself a folder (Chapter 3 > Narrator > Main, Aside; Chapter 3 > Veyra), takes only on the leaves: "
    "tracks_read gives the depths, chapter_track_state with children reads every leaf's item for the chapter folder and for the inner folder",
)
def nested_voice_folders(env: Env) -> str:
    g = env.lua(
        """
        local names = { 'Chapter 3', 'Narrator', 'Main', 'Aside', 'Veyra', 'Chapter 4' }
        local t = {}
        for _, n in ipairs(names) do t[n] = ci.add_track(n) end
        local d = { ['Chapter 3'] = 1, Narrator = 1, Main = 0, Aside = -1, Veyra = -1, ['Chapter 4'] = 0 }
        for n, v in pairs(d) do reaper.SetMediaTrackInfo_Value(t[n], 'I_FOLDERDEPTH', v) end
        ci.add_item(t.Main, args[1], 0, 8)
        ci.add_item(t.Aside, args[2], 8, 4)
        ci.add_item(t.Veyra, args[3], 0, 8)
        ci.save_and_reload(ci.rpp)
        local out = {}
        for _, n in ipairs(names) do out[n] = reaper.GetTrackGUID(ci.track_by_name(n)) end
        return out
        """,
        env.media_path("tone_a"),
        env.media_path("tone_b"),
        env.media_path("tone_c"),
    )
    rows = env.send("tracks_read", until={"TRACKS_READ_END"})
    deltas = [(e[4], e[5]) for e in rows if e[0] == "TRACKS_ROW"]
    assert deltas == [("Chapter 3", "1"), ("Narrator", "1"), ("Main", "0"), ("Aside", "-1"), ("Veyra", "-1"), ("Chapter 4", "0")], deltas
    seen = {}
    for folder in ("Chapter 3", "Narrator"):
        ev = env.send("chapter_track_state", g[folder], "children", until={"TRACK_STATE_END", "TRACK_STALE"})
        seen[folder] = sorted((e[8].replace("\\", "/").rsplit("/", 1)[-1], e[10]) for e in ev if e[0] == "TRACK_ITEM")
    assert seen["Chapter 3"] == sorted([("tone_a.wav", g["Main"]), ("tone_b.wav", g["Aside"]), ("tone_c.wav", g["Veyra"])]), seen
    assert seen["Narrator"] == sorted([("tone_a.wav", g["Main"]), ("tone_b.wav", g["Aside"])]), seen
    import os
    import shutil

    keep = os.environ.get("NARRATION_CI_KEEP_RPP")
    if keep:
        shutil.copy(env.lua("return ci.rpp"), keep)
    return f"depths {deltas}; Chapter 3 children read {len(seen['Chapter 3'])} items, Narrator folder {len(seen['Narrator'])}"


@scenario(
    "booth_voices",
    "arm_only, record_start, record_stop",
    "#3232: the Booth's flow on a nested layout: arm the voice the host picks (a direct child of the chapter folder, here a folder of its own), record, stop; "
    "the take is an item, on which track, and still found through the chapter folder after a save",
    needs_audio=True,
)
def record_on_nested_voice(env: Env) -> str:
    g = env.lua(
        """
        local names = { 'Chapter 3', 'Narrator', 'Main', 'Aside', 'Veyra', 'Chapter 4' }
        local t = {}
        for _, n in ipairs(names) do t[n] = ci.add_track(n) end
        local d = { ['Chapter 3'] = 1, Narrator = 1, Main = 0, Aside = -1, Veyra = -1, ['Chapter 4'] = 0 }
        for n, v in pairs(d) do reaper.SetMediaTrackInfo_Value(t[n], 'I_FOLDERDEPTH', v) end
        ci.save_and_reload(ci.rpp)
        local out = {}
        for _, n in ipairs(names) do out[n] = reaper.GetTrackGUID(ci.track_by_name(n)) end
        return out
        """
    )
    landed = {}
    for start, voice in ((0, "Narrator"), (10, "Main")):
        env.lua(f"reaper.SetEditCurPos({start}, false, false) return true")
        env.ok("arm_only", g[voice], until="ARMED")
        env.ok("record_start", g[voice], until="RECORD_STARTED")
        env.wait_for(lambda start=start: position(env) > start + 1.2, timeout=8, what="the take to run over a second")
        env.ok("record_stop", until="RECORD_STOPPED")
        env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
        before = sum(len(v) for v in landed.values())
        items = per_track(settled_items(env, before + 1))
        landed = {k: v for k, v in items.items()}
    env.lua("reaper.Main_SaveProject(0, false) return true")
    import os
    import shutil

    keep = os.environ.get("NARRATION_CI_KEEP_RPP")
    if keep:
        shutil.copy(env.lua("return ci.rpp"), keep + ".recorded")
    return f"items per track after recording on the folder voice, then on the leaf: {landed}"


@scenario(
    "booth_voices",
    "track_create, arm_only, record_start, record_stop, chapter_track_state",
    "#3232: the narrator's flow without a save: the Booth adds a voice to the chapter folder, records a take on it, and opens Editing; "
    "the saved .rpp (all the Editing read has) holds no item and REAPER reports unsaved changes, while the live folder read has the take; a save puts it in the file",
    needs_audio=True,
)
def record_into_unsaved_voice(env: Env) -> str:
    g = env.lua(
        """
        local names = { 'Book', 'Chapter 3', 'Narrator', 'After' }
        local t = {}
        for _, n in ipairs(names) do t[n] = ci.add_track(n) end
        reaper.SetMediaTrackInfo_Value(t.Book, 'I_FOLDERDEPTH', 1)
        reaper.SetMediaTrackInfo_Value(t['Chapter 3'], 'I_FOLDERDEPTH', 1)
        reaper.SetMediaTrackInfo_Value(t.Narrator, 'I_FOLDERDEPTH', -2)
        ci.save_and_reload(ci.rpp)
        return { folder = reaper.GetTrackGUID(ci.track_by_name('Chapter 3')) }
        """
    )
    created = env.ok("track_create", "Veyra", g["folder"], until="TRACK_CREATED")
    veyra = env.lua("return reaper.GetTrackGUID(ci.track_by_name('Veyra'))")
    env.ok("arm_only", veyra, until="ARMED")
    env.ok("record_start", veyra, until="RECORD_STARTED")
    env.wait_for(lambda: position(env) > 1.2, timeout=8, what="the take to run over a second")
    env.ok("record_stop", until="RECORD_STOPPED")
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    settled_items(env, 1)
    rpp = env.lua("return ci.rpp")
    saved = Path(rpp).read_text(encoding="utf-8")
    assert "<ITEM" not in saved and "Veyra" not in saved, "the saved file already holds the take or the new voice"
    assert env.lua("return reaper.IsProjectDirty(0)") != 0, "REAPER does not report unsaved changes after the take"
    live = env.send("chapter_track_state", g["folder"], "children", until={"TRACK_STATE_END", "TRACK_STALE"})
    rows = [e[10] for e in live if e[0] == "TRACK_ITEM"]
    assert rows == [veyra], f"the live folder read {rows}"
    env.lua("reaper.Main_SaveProject(0, false) return true")
    assert "<ITEM" in Path(rpp).read_text(encoding="utf-8"), "a save did not write the take"
    return f"voice {created[3:5]} added after the save; saved file has no item and no Veyra while REAPER is dirty; live read has 1 item on Veyra; after a save the file has the item"


def _arrange_unsaved_take(env: Env) -> tuple[str, str, str]:
    """The #3232 flow up to Editing: a chapter folder saved, a voice added to it and a take recorded on it, nothing saved since. Answers the folder, the voice and the .rpp."""
    g = env.lua(
        """
        local names = { 'Book', 'Chapter 3', 'Narrator', 'After' }
        local t = {}
        for _, n in ipairs(names) do t[n] = ci.add_track(n) end
        reaper.SetMediaTrackInfo_Value(t.Book, 'I_FOLDERDEPTH', 1)
        reaper.SetMediaTrackInfo_Value(t['Chapter 3'], 'I_FOLDERDEPTH', 1)
        reaper.SetMediaTrackInfo_Value(t.Narrator, 'I_FOLDERDEPTH', -2)
        ci.save_and_reload(ci.rpp)
        return { folder = reaper.GetTrackGUID(ci.track_by_name('Chapter 3')) }
        """
    )
    env.ok("track_create", "Veyra", g["folder"], until="TRACK_CREATED")
    veyra = env.lua("return reaper.GetTrackGUID(ci.track_by_name('Veyra'))")
    env.ok("arm_only", veyra, until="ARMED")
    env.ok("record_start", veyra, until="RECORD_STARTED")
    env.wait_for(lambda: position(env) > 1.2, timeout=8, what="the take to run over a second")
    env.ok("record_stop", until="RECORD_STOPPED")
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    settled_items(env, 1)
    return g["folder"], veyra, env.lua("return ci.rpp")


@scenario(
    "save_project",
    "track_create, arm_only, record_start, record_stop, save_project, chapter_track_state",
    "#3262: the take recorded onto a new voice since the last save is written to the .rpp by save_project, which adds no undo point and leaves REAPER clean; "
    "a second save answers the same",
    needs_audio=True,
)
def save_project_writes_the_take(env: Env) -> str:
    folder, veyra, rpp = _arrange_unsaved_take(env)
    before = Path(rpp).read_text(encoding="utf-8")
    assert "<ITEM" not in before and "Veyra" not in before, "the saved file already holds the take or the new voice"
    assert env.lua("return reaper.IsProjectDirty(0)") != 0, "REAPER does not report unsaved changes after the take"
    undo_before = env.lua("return reaper.Undo_CanUndo2(0)")
    saved = env.ok("save_project", rpp, until="SAVED")
    after = Path(rpp).read_text(encoding="utf-8")
    assert "<ITEM" in after and "Veyra" in after, "save_project did not write the take and the new voice"
    assert env.lua("return reaper.IsProjectDirty(0)") == 0, "REAPER still reports unsaved changes after save_project"
    assert env.lua("return reaper.Undo_CanUndo2(0)") == undo_before, "save_project added or took an undo point"
    again = env.ok("save_project", rpp, until="SAVED")
    assert again[2:] == saved[2:], f"a second save answered {again[2:]} after {saved[2:]}"
    live = env.send("chapter_track_state", folder, "children", until={"TRACK_STATE_END", "TRACK_STALE"})
    assert [e[10] for e in live if e[0] == "TRACK_ITEM"] == [veyra], "the folder read lost the take after the save"
    return f"saved file had no item and no Veyra; save_project answered SAVED tracks={saved[2]} items={saved[3]}; the file now holds the item on Veyra, REAPER is clean, the undo top is unchanged ({undo_before!r}), a second save answers the same"


@scenario(
    "save_project",
    "save_project",
    "#3262: refusals write nothing and leave REAPER answering: another project open, recording and a project never saved (no file dialog)",
    needs_audio=True,
)
def save_project_refusals(env: Env) -> str:
    _folder, veyra, rpp = _arrange_unsaved_take(env)
    before = Path(rpp).read_text(encoding="utf-8")
    other = env.refused("save_project", str(Path(rpp).with_name("NotThisOne.rpp")))
    assert "different project" in other[2], other
    assert Path(rpp).read_text(encoding="utf-8") == before, "a refused save wrote the file"
    # Recording: the take above is stopped, so start another and ask while it runs.
    env.ok("arm_only", veyra, until="ARMED")
    env.ok("record_start", veyra, until="RECORD_STARTED")
    env.wait_for(lambda: position(env) > 0.3, timeout=8, what="the take to run")
    recording = env.refused("save_project", rpp)
    assert "recording" in recording[2], recording
    env.ok("record_stop", until="RECORD_STOPPED")
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    settled_items(env, 2)
    # A project that was never saved has no file; the save must not open REAPER's file dialog (which would stop the bridge).
    env.lua("reaper.Main_SaveProject(0, false) return true")
    env.lua("reaper.Main_OnCommand(40023, 0) return true")
    env.wait_for(lambda: env.lua("local _, p = reaper.EnumProjects(-1, '') return p") == "", what="a new, unsaved project")
    never = env.refused("save_project", rpp)
    assert "never been saved" in never[2], never
    env.ok("ping", until="PONG")
    env.lua("reaper.Main_openProject('noprompt:' .. ci.rpp) return true")
    return f"another project, recording and a never-saved project were each refused with nothing written ({other[2][:40]!r}, {recording[2][:30]!r}, {never[2][:40]!r}); the bridge still answered ping. Not run: a read-only file, because REAPER 7.82 stops answering the bridge on it (the host checks the file first)"


def armed_names(env: Env) -> list[str]:
    """The names of the armed tracks, in track order."""
    return env.lua(
        """
        local out = {}
        for i = 0, reaper.CountTracks(0) - 1 do
          local t = reaper.GetTrack(0, i)
          if reaper.GetMediaTrackInfo_Value(t, 'I_RECARM') ~= 0 then out[#out + 1] = select(2, reaper.GetTrackName(t)) end
        end
        return out
        """
    )


def monitoring(env: Env) -> dict[str, int]:
    """Every track's I_RECMON by name."""
    return env.lua(
        """
        local out = {}
        for i = 0, reaper.CountTracks(0) - 1 do
          local t = reaper.GetTrack(0, i)
          out[select(2, reaper.GetTrackName(t))] = math.floor(reaper.GetMediaTrackInfo_Value(t, 'I_RECMON'))
        end
        return out
        """
    )


def set_monitoring(env: Env, name: str, value: int) -> None:
    env.lua("reaper.SetMediaTrackInfo_Value(ci.track_by_name(args[1]), 'I_RECMON', tonumber(args[2])) return true", name, str(value))


def project_marks(env: Env) -> dict:
    """What a narrator's undo history and unsaved-changes mark would show: the change count, the dirty flag and the top undo label."""
    return env.lua("return { changes = reaper.GetProjectStateChangeCount(0), dirty = reaper.IsProjectDirty(0), undo = reaper.Undo_CanUndo2(0) or '' }")


@scenario(
    "booth_voices",
    "arm_lane, monitor_restore",
    "#3428: arm_lane with monitor turns the lane's input monitoring on only where it is off, adds no undo point and does not move the change count; "
    "monitor_restore puts back only what it changed",
    needs_audio=True,
)
def arm_lane_monitors_and_restores(env: Env) -> str:
    g = folder_book(env)
    # I_RECMON reads 0 off, 1 on, 2 on-but-silent-while-recording. A track the CI helper inserted reads the value REAPER's defaults give it, so each is set.
    default = monitoring(env)
    for name, value in {"Narrator": 0, "Veyra": 0, "Drone": 2, "Chapter 3": 0, "Chapter 4": 0}.items():
        set_monitoring(env, name, value)
    assert monitoring(env) == {"Chapter 3": 0, "Narrator": 0, "Veyra": 0, "Drone": 2, "Chapter 4": 0}, "I_RECMON does not read back what was set"
    arm_only_by_hand(env, "Narrator")
    before = project_marks(env)

    on = env.ok("arm_lane", g["Veyra"], "monitor", until="ARMED")
    assert on[2:6] == [g["Veyra"], "1", "1", "1"], f"arm_lane with monitor answered {on}"
    after_on = monitoring(env)
    assert after_on == {"Chapter 3": 0, "Narrator": 0, "Veyra": 1, "Drone": 2, "Chapter 4": 0}, f"only the lane's monitoring changes: {after_on}"
    assert project_marks(env) == before, f"monitoring moved the change count, the dirty flag or the undo history: {project_marks(env)} against {before}"

    # A lane the narrator already monitors (auto) is left as it is, and the lane left goes back.
    auto = env.ok("arm_lane", g["Drone"], "monitor", until="ARMED")
    assert auto[5] == "0", f"a lane already monitored must not be turned on again: {auto}"
    moved = monitoring(env)
    assert moved == {"Chapter 3": 0, "Narrator": 0, "Veyra": 0, "Drone": 2, "Chapter 4": 0}, f"the earlier lane goes back and the monitored one stays: {moved}"
    again = env.ok("monitor_restore", until="MONITOR_RESTORED")
    assert again[2:5] == ["0", "0", "0"], f"nothing was ours to put back: {again}"
    assert monitoring(env)["Drone"] == 2, "monitoring the narrator had on stays on"

    # The narrator switches a monitored lane to auto meanwhile: it is theirs and is kept.
    env.ok("arm_lane", g["Veyra"], "monitor", until="ARMED")
    set_monitoring(env, "Veyra", 2)
    kept = env.ok("monitor_restore", until="MONITOR_RESTORED")
    assert kept[2:5] == ["0", "1", "0"], f"a changed value must be kept: {kept}"
    assert monitoring(env)["Veyra"] == 2, "the narrator's auto monitoring was put back to off"
    set_monitoring(env, "Veyra", 0)

    # The ordinary leave: turned on, then put back, and the file that guards a crash is gone.
    env.ok("arm_lane", g["Veyra"], "monitor", until="ARMED")
    ledger = env.lua("local f = io.open(reaper.GetResourcePath() .. '/narration_monitor_ledger.txt', 'r') if f then f:close() end return f ~= nil")
    assert ledger, "a monitored lane leaves its ledger in REAPER's resource folder"
    put = env.ok("monitor_restore", until="MONITOR_RESTORED")
    assert put[2:5] == ["1", "0", "0"], f"restore answered {put}"
    assert monitoring(env)["Veyra"] == 0, "the lane's monitoring is back to off"
    ledger = env.lua("local f = io.open(reaper.GetResourcePath() .. '/narration_monitor_ledger.txt', 'r') if f then f:close() end return f ~= nil")
    assert not ledger, "the ledger is removed once everything is put back"
    assert project_marks(env) == before, f"arming and putting back monitoring changed the project marks: {project_marks(env)} against {before}"

    # A take with the lane monitored: monitoring stays on through it; a restore asked during it touches nothing and is done after the stop.
    env.ok("arm_lane", g["Veyra"], "monitor", until="ARMED")
    env.lua("reaper.SetEditCurPos(2, false, false) return true")
    env.ok("record_start", g["Veyra"], until="RECORD_STARTED")
    env.wait_for(lambda: position(env) > 3.2, timeout=8, what="the take to run over a second")
    env.refused("arm_lane", g["Narrator"], "monitor")
    assert monitoring(env)["Narrator"] == 0 and monitoring(env)["Veyra"] == 1, "a refused arm_lane changed the monitoring"
    waiting = env.ok("monitor_restore", until="MONITOR_RESTORED")
    assert waiting[2:6] == ["0", "0", "1"], f"a restore during a take must wait: {waiting}"
    assert monitoring(env)["Veyra"] == 1, "monitoring was changed under a take"
    env.ok("record_stop", until="RECORD_STOPPED")
    env.wait_for(lambda: play_state(env) == 0, what="REAPER to stop")
    env.wait_for(lambda: monitoring(env)["Veyra"] == 0, what="the waiting restore to run after the stop")
    return (
        f"I_RECMON read back 0/1/2 as set (a CI-inserted track read {default}); arm_lane monitor turned on one lane, left the narrator's auto alone, "
        f"kept a value changed meanwhile and put back its own; change count, dirty flag and undo label unchanged ({before}); "
        f"a restore during a take waited and ran after the stop"
    )


@scenario(
    "booth_voices",
    "track_create, arm_lane",
    "#3670, #3333: track_create gives the new track (plain, voice in a folder, child of a new chapter folder) input monitoring on and arms it "
    "as the one armed track; arming it again with arm_lane leaves it on; the other tracks' monitoring is not touched",
)
def track_create_monitors(env: Env) -> str:
    g = folder_book(env)
    for name in ("Narrator", "Veyra", "Drone", "Chapter 3", "Chapter 4"):
        set_monitoring(env, name, 0)
    before = monitoring(env)
    arm_only_by_hand(env, "Narrator")
    env.ok("track_create", "Plain", until="TRACK_CREATED")
    after_plain = armed_names(env)
    voice = env.ok("track_create", "Newcomer", g["Chapter 3"], until="TRACK_CREATED")
    after_voice = armed_names(env)
    env.ok("track_create", "Chapter 9", "", "Narrator 9", until="TRACK_CREATED")
    after_folder = armed_names(env)
    assert (after_plain, after_voice, after_folder) == (["Plain"], ["Newcomer"], ["Narrator 9"]), (
        f"each created track is the one armed track: {after_plain} {after_voice} {after_folder}"
    )
    created = monitoring(env)
    assert {k: v for k, v in created.items() if k in before} == before, f"a track that was there changed its monitoring: {created}"
    assert [created[n] for n in ("Plain", "Newcomer", "Narrator 9")] == [1, 1, 1], f"new tracks must monitor: {created}"
    armed = env.ok("arm_lane", voice[2], "monitor", until="ARMED")
    after = monitoring(env)
    assert after["Newcomer"] == 1 and armed[5] == "0", f"arming a created track must leave it monitored, with nothing turned on again: {armed} {after}"
    # The untouched folder track (Chapter 9) shows what REAPER's own insert gives in this scratch config; if it reads 1 the 0-to-1 step is proven by the harness only.
    return f"after create (REAPER 7.x): Plain {created['Plain']}, Newcomer {created['Newcomer']}, Narrator 9 {created['Narrator 9']}, Chapter 9 folder {created['Chapter 9']}; armed after each create {after_plain} {after_voice} {after_folder}; after arm_lane monitor: Newcomer {after['Newcomer']}, answer {armed}; earlier tracks unchanged"
