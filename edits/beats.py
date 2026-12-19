"""Cuts on the beat: moves each change of picture onto the nearest beat of the music.

The song listener (edits/listen.py, which uses librosa) already wrote down every beat of every song. This reads
those beat times, works out where each one falls in the video, and trims or stretches photos and quiet clips a
little so each cut lands on a beat. Clips where someone is talking are left whole, and nothing else is moved.

  python3 edits/beats.py <video>                    only look: how far each cut is from a beat (changes nothing)
  python3 edits/beats.py <video> --snap             move the cuts onto the beat
        --every 1|2|4     which beats count: every beat, every 2nd (the strong ones) or every 4th.
                          Left out, it uses the video's own ♪ setting (every beat when that says "pick").
        --keep i3,i7      pieces to leave alone, on top of the talking clips
        --move i4         talking clips that may be trimmed anyway
It works on the project that's open (or AVE_PROJECT). Before changing a video it keeps a dated copy in
.project/history, and the person can press Undo in the editor.
"""
import datetime, json, pathlib, re, sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

FPS = 30
NO_OVERLAP = ("cut", "black", "", None)  # every other transition plays over the end of one piece and the start of the next
SHORTEST = 0.6   # never trim a piece shorter than this to reach a beat
ON_BEAT = 1 / FPS + 0.002  # a cut this close to a beat is on it (cuts can only sit on whole video frames)


def length(it):
    """A piece's length in whole video frames, the same rule the editor and the video maker use."""
    raw = (it["out"] - it["in"]) if it.get("kind") == "clip" else it["dur"]
    return max(1, round(raw * FPS)) / FPS


def overlap(items, i):
    """Seconds piece i shares with the next one (a crossfade plays over both)."""
    if i >= len(items) - 1 or items[i].get("transition") in NO_OVERLAP:
        return 0.0
    return min(items[i].get("trans_len", 0.5), length(items[i]) / 2, length(items[i + 1]) / 2)


def cuts(items):
    """When each change of picture happens, in seconds into the video: [(item id, time), ...].
    For a transition that overlaps, it's the middle of it."""
    t, out = 0.0, []
    for i, it in enumerate(items[:-1]):
        x = overlap(items, i)
        out.append((it.get("id"), t + length(it) - x / 2))
        t += length(it) - x
    return out


def video_beats(music, notes, every=1):
    """Every beat that plays in the video, in seconds into the video. `notes` is the song listener's notes
    ({song name: {"beats": [...]}}). With every=2 only the 1st, 3rd, 5th... beat of each song counts."""
    out = set()
    for c in (music or {}).get("clips") or []:
        beats = (notes.get(c.get("song")) or {}).get("beats") or []
        a, n = float(c.get("in") or 0), float(c.get("len") or 0)
        for i, b in enumerate(beats):
            if i % every == 0 and a - 1e-6 <= b <= a + n:
                out.add(round(float(c.get("start") or 0) + b - a, 3))
    return sorted(out)


def nearest(beats, t):
    return min(beats, key=lambda b: abs(b - t)) if beats else None


def gap(beats):
    d = sorted(b - a for a, b in zip(beats, beats[1:]))
    return d[len(d) // 2] if d else 0.5


def snap(items, beats, fixed=(), longest=None, shortest=SHORTEST):
    """Change clip "out"s and photo "dur"s so each cut lands on a beat. Pieces whose id is in `fixed` keep their
    length. `longest` is {file name: its length in seconds}, so a clip is never stretched past its end.
    Changes `items` in place and returns one line per cut: {"id", "was", "now", "beat", "moved", "why"}."""
    longest = longest or {}
    reach = gap(beats) * 0.75  # never move a cut further than this
    t, report = 0.0, []
    for i, it in enumerate(items[:-1]):
        d, x = length(it), overlap(items, i)
        cut = t + d - x / 2
        line = {"id": it.get("id"), "was": round(cut, 3), "now": round(cut, 3), "beat": nearest(beats, cut), "moved": 0.0, "why": ""}
        report.append(line)
        if it.get("id") in fixed:
            line["why"] = "left whole"
        elif not beats:
            line["why"] = "no beats here"
        else:
            room = None  # how long this piece may get
            if it.get("kind") == "clip" and it.get("src") in longest:
                room = longest[it["src"]] - it["in"] - 0.05
            for b in sorted(beats, key=lambda b: abs(b - cut)):
                if abs(b - cut) > reach:
                    line["why"] = "no beat close enough"
                    break
                nd = max(1, round((d + b - cut) * FPS)) / FPS
                if nd < shortest or (room is not None and nd > room):
                    continue
                if it.get("kind") == "clip":
                    it["out"] = round(it["in"] + nd, 3)
                else:
                    it["dur"] = round(nd, 3)
                x2 = overlap(items, i)  # a shorter piece can shorten its own transition a hair
                d = length(it)
                line.update(now=round(t + d - x2 / 2, 3), beat=b, moved=round(t + d - x2 / 2 - cut, 3))
                x = x2
                break
            else:
                line["why"] = "would make it too short or run past the end of the clip"
        t += d - x
    return report


def on_beat(report):
    return sum(1 for r in report if r["beat"] is not None and abs(r["now"] - r["beat"]) <= ON_BEAT)


def spoken(srt_file):
    """[(from, to), ...] in seconds for every line of talking in a transcript (not "(music)" notes)."""
    out = []
    try:
        blocks = re.split(r"\n\s*\n", srt_file.read_text())
    except OSError:
        return out
    for b in blocks:
        m = re.search(r"(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)\s*\n(.*)", b, re.S)
        if not m:
            continue
        words = re.sub(r"[\(\[].*?[\)\]]", "", m.group(9)).strip(" -\n")
        if words:
            g = [int(v) for v in m.groups()[:8]]
            out.append((g[0] * 3600 + g[1] * 60 + g[2] + g[3] / 1000, g[4] * 3600 + g[5] * 60 + g[6] + g[7] / 1000))
    return out


def talking(proj, items):
    """Ids of the clips where someone talks (with their sound on): those are left whole."""
    ids, seen = set(), {}
    for it in items:
        if it.get("kind") != "clip" or float(it.get("volume", 1) or 0) <= 0:
            continue
        src = it.get("src", "")
        if src not in seen:
            seen[src] = spoken(proj.transcripts / f"{src}.srt")
        if sum(max(0, min(b, it["out"]) - max(a, it["in"])) for a, b in seen[src]) >= 0.5:
            ids.add(it.get("id"))
    return ids


def main():
    a = sys.argv[1:]
    if not a or a[0].startswith("-"):
        return print(__doc__)
    import listen, paths  # noqa: E402  (the song notes, and which project is open)
    name, flags = a[0], a[1:]

    def flag(f, default=""):
        return flags[flags.index(f) + 1] if f in flags and flags.index(f) + 1 < len(flags) else default
    proj = paths.current()
    f = proj.videos / f"{name}.json"
    if not f.exists():
        return print(f"There's no video called {name} in {proj.name}.")
    text = f.read_text()
    P = json.loads(text)
    items = P.get("items") or []
    songs = [c.get("song") for c in (P.get("music") or {}).get("clips") or [] if c.get("song")]
    if not songs:
        return print("This video has no music yet, so there's no beat to cut to. Add a song first.")
    notes = listen.load_notes()
    new = [s for s in songs if not (notes.get(s) or {}).get("beats")]
    if new:
        return print("The song listener hasn't heard these yet: " + ", ".join(new) + f'\nRun: python3 "{pathlib.Path(__file__).parent / "listen.py"}" "{new[0]}"  and then try again.')
    every = flag("--every") or str((P.get("beat") or {}).get("every") or "1")
    every = int(every) if every in ("1", "2", "4") else 1
    beats = video_beats(P.get("music"), notes, every)
    keep = (talking(proj, items) | set(filter(None, flag("--keep").split(",")))) - set(filter(None, flag("--move").split(",")))
    try:
        lib = json.loads((proj.work / "library.json").read_text())
        longest = {v["name"]: v["dur"] for v in lib.get("videos", []) if v.get("dur")}
    except (OSError, ValueError, KeyError):
        longest = {}
    doit = "--snap" in flags
    work = items if doit else json.loads(json.dumps(items))
    before = [{"now": t, "beat": nearest(beats, t)} for _, t in cuts(items)]
    report = snap(work, beats, keep, longest)
    which = {1: "every beat", 2: "every 2nd beat", 4: "every 4th beat"}[every]
    print(f"{len(report)} cuts, {on_beat(before)} already on the beat ({which}, a beat about every {gap(beats):.2f} s).")
    for r in report:
        if r["moved"]:
            print(f"  {r['id']}: {'moves' if not doit else 'moved'} {abs(r['moved']):.2f} s {'later' if r['moved'] > 0 else 'earlier'}, onto the beat at {r['beat']:.2f} s")
        elif r["why"]:
            print(f"  {r['id']}: {r['why']}")
    if not doit:
        return print(f"After --snap, {on_beat(report)} of {len(report)} would be on the beat. Nothing was changed.")
    if json.dumps(P, ensure_ascii=False, indent=1) == text or not any(r["moved"] for r in report):
        return print("Nothing needed to move.")
    hist = proj.keep / "history"
    hist.mkdir(parents=True, exist_ok=True)
    (hist / f"{name}_before-beats_{datetime.datetime.now():%Y-%m-%d_%H%M%S}.json").write_text(text)
    f.write_text(json.dumps(P, ensure_ascii=False, indent=1))
    print(f"Done: {on_beat(report)} of {len(report)} cuts are on the beat now. The talking clips were left whole.")


if __name__ == "__main__":
    main()
