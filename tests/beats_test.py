"""Checks for cuts on the beat (edits/beats.py): run  python3 tests/beats_test.py
- the song listener (librosa) finds the beats of a click track made right here, to within a few hundredths of a second
- beats.snap() moves photo and quiet-clip cuts onto those beats, leaves talking clips whole, and never
  stretches a clip past its end or trims a piece too short
- beats.py and the video maker agree on which transitions overlap and on when each piece starts"""
import copy, json, os, pathlib, subprocess, sys, tempfile
APP = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP / "edits"))
import beats as BT, tools

GRID = [round(0.5 * i, 2) for i in range(1, 80)]  # a song at 120 beats a minute


def items():
    return [
        {"id": "i1", "kind": "photo", "src": "a.jpg", "dur": 3.2},
        {"id": "i2", "kind": "photo", "src": "b.jpg", "dur": 2.9, "transition": "crossfade", "trans_len": 0.6},
        {"id": "i3", "kind": "clip", "src": "talk.mov", "in": 4.0, "out": 9.37, "volume": 1},
        {"id": "i4", "kind": "clip", "src": "quiet.mov", "in": 1.0, "out": 4.8, "volume": 0},
        {"id": "i5", "kind": "clip", "src": "short.mov", "in": 0.0, "out": 2.8, "volume": 0},
        {"id": "i6", "kind": "photo", "src": "c.jpg", "dur": 3.0},
    ]


def snapping():
    music = {"clips": [{"song": "Click.wav", "start": 0, "in": 0, "len": 40}]}
    beats = BT.video_beats(music, {"Click.wav": {"beats": GRID}})
    assert beats == GRID
    assert BT.video_beats(music, {"Click.wav": {"beats": GRID}}, every=2) == GRID[::2]
    # a song that starts 10 s into the video, 2 s into the song
    late = BT.video_beats({"clips": [{"song": "Click.wav", "start": 10, "in": 2, "len": 3}]}, {"Click.wav": {"beats": GRID}})
    assert late[0] == 10.0 and late[-1] == 13.0, late

    its = items()
    before = copy.deepcopy(its)
    rep = BT.snap(its, beats, fixed={"i3"}, longest={"quiet.mov": 20.0, "short.mov": 2.85})
    by = {r["id"]: r for r in rep}
    assert len(rep) == 5
    for i in ("i1", "i2", "i4", "i5"):  # every cut that may move lands on a beat, to within one video frame
        assert abs(by[i]["now"] - by[i]["beat"]) <= BT.ON_BEAT, by[i]
    assert its[2] == before[2] and by["i3"]["why"] == "left whole"      # the talking clip is untouched
    assert its[4]["out"] <= 2.85 - 0.05 + 1e-6, its[4]                  # never past the end of the clip
    assert all(BT.length(it) >= BT.SHORTEST for it in its)
    assert [it["id"] for it in its] == [it["id"] for it in before] and its[5] == before[5]  # nothing else moved
    assert BT.on_beat(rep) == 4
    # where the cuts really are afterwards, worked out from scratch
    after = dict(BT.cuts(its))
    for i in ("i1", "i2", "i4", "i5"):
        assert abs(after[i] - by[i]["now"]) < 1e-6
    # with no beat near (music ended), cuts are left alone
    its2 = items()
    rep2 = BT.snap(its2, [1.0, 1.5], fixed=())
    assert its2[3:] == items()[3:] and rep2[-1]["why"] == "no beat close enough"
    print("snap ok:", ", ".join(f"{r['id']} {r['moved']:+.2f}" for r in rep))


def same_as_video_maker():
    import render
    assert set(render.XFADE) & set(BT.NO_OVERLAP) == set(), "a transition changed: update beats.NO_OVERLAP"
    its = items()
    its[3]["transition"], its[0]["transition"] = "whip", "black"
    r = copy.deepcopy(its); render.layout(r)
    t = 0.0
    for i, it in enumerate(its):
        assert abs(r[i]["_start"] - t) < 1e-6 and abs(r[i]["_x"] - BT.overlap(its, i)) < 1e-6, (i, r[i]["_start"], t)
        t += BT.length(it) - BT.overlap(its, i)
    print("layout ok: same starts as the video maker")


def srt():
    with tempfile.TemporaryDirectory() as d:
        f = pathlib.Path(d) / "x.srt"
        f.write_text("1\n00:00:00,000 --> 00:00:01,800\n (gentle music)\n\n2\n00:00:01,800 --> 00:00:05,600\n - My family was never\n\n")
        assert BT.spoken(f) == [(1.8, 5.6)], BT.spoken(f)
    print("transcript ok")


LISTEN = r"""
import json, sys
import numpy as np
sys.path.insert(0, sys.argv[1])
import listen
sr, secs, bpm = 22050, 24, 120
y = np.zeros(sr * secs, dtype=np.float32)
n = int(sr * 0.03)
click = (np.sin(2 * np.pi * 1000 * np.arange(n) / sr) * np.exp(-np.arange(n) / (sr * 0.006))).astype(np.float32)
for k in range(1, secs * bpm // 60):
    i = int(k * 60 / bpm * sr)
    y[i:i + n] += click * (1.0 if k % 2 == 0 else 0.7)
out = listen.shape(y, sr)
print(json.dumps({"tempo": out["tempo"], "beats": out["beats"]}))
"""


def librosa_finds_the_beat():
    lp = tools.listen_python()
    if not lp:
        return print("SKIPPED: the song listener isn't set up on this Mac (setup.py adds it), so librosa wasn't tried")
    r = subprocess.run([lp, "-c", LISTEN, str(APP / "edits")], capture_output=True, text=True, timeout=300,
                       env={**os.environ, "AVE_LISTEN_CHILD": "1"})
    assert r.returncode == 0, r.stderr[-1500:]
    out = json.loads(r.stdout.strip().splitlines()[-1])
    assert out["tempo"] in (60, 120, 240) or abs(out["tempo"] - 120) <= 3, out["tempo"]
    assert len(out["beats"]) >= 30, len(out["beats"])
    off = [abs(b - round(b * 2) / 2) for b in out["beats"]]  # how far each beat it found is from a real click
    assert max(off) <= 0.07, max(off)
    # and a video cut to those beats ends up on the clicks
    its = items()
    rep = BT.snap(its, BT.video_beats({"clips": [{"song": "c", "start": 0, "in": 0, "len": 24}]}, {"c": out}), fixed={"i3"}, longest={"short.mov": 2.85})
    assert BT.on_beat(rep) == 4, rep
    print(f"librosa ok: {out['tempo']} beats a minute, {len(out['beats'])} beats, the furthest {max(off):.3f} s from a click")


snapping()
same_as_video_maker()
srt()
librosa_finds_the_beat()
print("all good")
