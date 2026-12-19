"""Storyboards: the numbered shot list a person reads, changes and OKs before a video is built.

A storyboard is a small file in the project, <project>/.project/storyboards/<name>.json. Claude writes it, the
person reads it on the storyboard page (http://localhost:4849/storyboard?folder=<project folder>), changes what
they want, and clicks "OK, build it". Only then does the build start. One project can hold several (one for each
video, or one for each short clip cut from a long video).

  python3 edits/storyboard.py list                 every storyboard in the open project, and where each stands
  python3 edits/storyboard.py check <name>         checks the file Claude just wrote, numbers the shots, adds up the
                                                    time, and prints the link to give the person
  python3 edits/storyboard.py status <name>        draft, ok or skip, plus what the person changed
  python3 edits/storyboard.py ok <name>            mark it OK (only when the person said so in their own words)
  python3 edits/storyboard.py credits <name>       the music credit lines that go in the video's description

The file:
  {"name": "video2", "title": "Lake Week", "shape": "wide" | "tall" | "square", "status": "draft",
   "why": "one line: what this video is and why these shots", "target": "about 40 seconds",
   "captions": "how the words on screen will look, in plain words",
   "music": {"song": "Free Starter Songs/Calm/Sincere Love.m4a", "why": "calm guitar, swells at 0:52",
             "source": "where it came from (a link)", "license": "CC0 (public domain)", "credit": "",
             "claim_risk": "none known", "checked": "2026-12-19", "beat": "2"},
   "shots": [{"see": "what you see", "hear": "what you hear, or the words said", "secs": 4.5,
              "src": "IMG_0007.MOV", "in": 2.0, "out": 6.5, "words": "words on screen, if any",
              "focus": {"x": 0.6, "y": 0.5}}],
   "note": "anything else the person wants Claude to know"}
"see" and "secs" are what matter; the rest is optional. "src" with "in" lets the page show the real picture.
"""
import datetime, hashlib, json, pathlib, re, subprocess, sys
from urllib.parse import quote

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import paths, tools  # noqa: E402
import settings as S  # noqa: E402

STATUSES = ("draft", "ok", "skip")
SHAPES = ("wide", "tall", "square")
NAME = re.compile(r"[\w-]+")
SHOT_TEXT = ("see", "hear", "words", "src")
TOP_TEXT = ("title", "why", "target", "captions", "note")
MUSIC_TEXT = ("song", "why", "source", "license", "credit", "claim_risk", "checked", "beat")
PHOTO = (".jpg", ".jpeg", ".png", ".heic")


def folder(proj):
    return proj.keep / "storyboards"


def names(proj):
    d = folder(proj)
    return sorted((f.stem for f in d.glob("*.json") if NAME.fullmatch(f.stem)), key=lambda n: (len(n), n)) if d.is_dir() else []


def _num(v, low=0.0):
    try:
        return max(low, round(float(v), 2))
    except (TypeError, ValueError):
        return None


def clean(data, name=""):
    """The same storyboard in a tidy, safe shape: shots numbered 1, 2, 3..., every shot with a length."""
    d = data if isinstance(data, dict) else {}
    out = {"name": name or str(d.get("name") or "")}
    for k in TOP_TEXT:
        out[k] = str(d.get(k) or "").strip()
    out["shape"] = d.get("shape") if d.get("shape") in SHAPES else "wide"
    out["status"] = d.get("status") if d.get("status") in STATUSES else "draft"
    m = d.get("music") if isinstance(d.get("music"), dict) else {}
    out["music"] = {k: str(m.get(k) or "").strip() for k in MUSIC_TEXT}
    shots = []
    for s in d.get("shots") or []:
        if not isinstance(s, dict):
            continue
        shot = {k: str(s.get(k) or "").strip() for k in SHOT_TEXT}
        a, b = _num(s.get("in")), _num(s.get("out"))
        secs = _num(s.get("secs"), 0.1)
        if secs is None:
            secs = round(b - a, 2) if a is not None and b is not None and b > a else 3.0
        shot["secs"] = secs
        if a is not None:
            shot["in"] = a
            if b is not None and b > a:
                shot["out"] = b
        f = s.get("focus")
        if isinstance(f, dict) and _num(f.get("x")) is not None:
            shot["focus"] = {"x": min(1, _num(f.get("x"))), "y": min(1, _num(f.get("y")) if _num(f.get("y")) is not None else 0.5)}
        if not (shot["see"] or shot["hear"] or shot["src"]):
            continue  # an empty row says nothing
        shot["n"] = len(shots) + 1
        shots.append(shot)
    out["shots"] = shots
    for k in ("made", "changed", "changed_by", "ok_at"):
        if d.get(k):
            out[k] = str(d[k])
    if isinstance(d.get("first"), list):  # the shots as Claude first wrote them, to show what the person changed
        out["first"] = d["first"]
    return out


def total(data):
    return round(sum(s.get("secs") or 0 for s in data.get("shots") or []), 1)


def clock(t):
    t = float(t)
    return f"{int(t // 60)}:{t % 60:04.1f}" if t >= 60 else f"{round(t, 1):g} s"


def load(proj, name):
    f = folder(proj) / f"{name}.json"
    if not NAME.fullmatch(name) or not f.exists():
        return None
    return clean(json.loads(f.read_text()), name)


def save(proj, name, data, by="claude"):
    """Save a storyboard. Anything the person changes turns an OK back into a draft only if the shots changed."""
    if not NAME.fullmatch(name):
        raise ValueError("A storyboard's name is letters, numbers and dashes only.")
    old = load(proj, name)
    d = clean(data, name)
    now = datetime.datetime.now().isoformat(timespec="seconds")
    d["made"] = (old or {}).get("made") or d.get("made") or now
    d["changed"], d["changed_by"] = now, by
    plain = [{k: v for k, v in s.items()} for s in d["shots"]]
    if by == "claude":
        d["first"] = plain  # what Claude proposed; the page shows what the person changed since
        # Only the person can OK a storyboard or set one aside. A rewrite by Claude keeps their answer only if
        # the shots are still the ones they answered about.
        same = bool(old) and "changed" in old and old["shots"] == d["shots"]  # "changed" is only there once it has been saved here
        d["status"] = old["status"] if same else "draft"
    elif old:
        d["first"] = old.get("first", old["shots"])
    else:
        d.pop("first", None)
    if d["status"] == "ok":
        d["ok_at"] = (old or {}).get("ok_at") if (old or {}).get("status") == "ok" and (old or {}).get("shots") == d["shots"] else now
    else:
        d.pop("ok_at", None)
    folder(proj).mkdir(parents=True, exist_ok=True)
    f = folder(proj) / f"{name}.json"
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1))
    tmp.replace(f)
    return d


def changes(data):
    """In plain words, what the person changed from what Claude first wrote."""
    first, now = data.get("first"), data.get("shots") or []
    if first is None or data.get("changed_by") != "you":
        return []
    out = []
    if len(now) != len(first):
        out.append(f"There are {len(now)} shots now (Claude wrote {len(first)}).")
    key = lambda s: (s.get("src"), s.get("in"), s.get("see"))  # noqa: E731
    was = {key(s): s for s in first}
    order_then = [key(s) for s in first if key(s) in {key(x) for x in now}]
    order_now = [key(s) for s in now if key(s) in was]
    if order_then != order_now:
        out.append("The order of the shots changed.")
    for s in now:
        o = was.get(key(s))
        if o is None:
            out.append(f"Shot {s['n']} is new or reworded: {s.get('see') or s.get('hear')}")
            continue
        if abs((o.get("secs") or 0) - (s.get("secs") or 0)) > 0.05:
            out.append(f"Shot {s['n']} is now {clock(s['secs'])} (was {clock(o['secs'])}).")
        for k, label in (("hear", "what you hear"), ("words", "the words on screen")):
            if (o.get(k) or "") != (s.get(k) or ""):
                out.append(f"Shot {s['n']}: {label} changed to: {s.get(k) or '(nothing)'}")
    return out


def credits(data):
    """The lines for the video's description. Empty when the song needs no credit."""
    m = data.get("music") or {}
    return m.get("credit", "").strip()


def link(proj, name=""):
    return f"http://localhost:{S.PORT}/storyboard?folder={quote(proj.root.name)}" + (f"&p={name}" if name else "")


def frame(proj, src, t=0.0):
    """A small picture of one moment in one of the project's own photos or videos (made once, then remembered)."""
    f = (proj.media / src).resolve()
    if proj.media.resolve() not in f.parents or not f.is_file():
        return None
    t = max(0.0, float(t))
    out = proj.work / "storyboard" / (hashlib.md5(f"{src}@{t:.2f}@{f.stat().st_mtime_ns}".encode()).hexdigest()[:16] + ".jpg")
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    cmd = [tools.ffmpeg(), "-v", "error", "-y"]
    if f.suffix.lower() not in PHOTO:
        cmd += ["-ss", f"{t:.2f}"]
    cmd += ["-i", str(f), "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", str(out)]
    try:
        subprocess.run(cmd, capture_output=True, timeout=40)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return out if out.exists() and out.stat().st_size else None


def summary(data):
    lines = [f"{data.get('title') or data['name']}: {len(data['shots'])} shots, {clock(total(data))} in all, {data['shape']}, {data['status']}"]
    for s in data["shots"]:
        lines.append(f"  {s['n']:>2}. {clock(s['secs']):>7}  {s.get('see') or s.get('hear')}")
    return "\n".join(lines)


def main():
    a = sys.argv[1:]
    proj = paths.current()
    if not a or a[0] == "list":
        ns = names(proj)
        if not ns:
            return print(f"No storyboards yet in {proj.name}.")
        for n in ns:
            d = load(proj, n)
            print(f"{n}: {d.get('title') or '(no title)'}, {len(d['shots'])} shots, {clock(total(d))}, {d['status']}")
        return print("See them all: " + link(proj))
    if len(a) < 2 or a[0] not in ("check", "status", "ok", "credits"):
        return print(__doc__)
    what, name = a[0], a[1]
    d = load(proj, name)
    if d is None:
        return print(f"There's no storyboard called {name} in {proj.name}. It goes in {folder(proj)}/{name}.json")
    if what == "check":
        raw = json.loads((folder(proj) / f"{name}.json").read_text())
        by = "you" if raw.get("changed_by") == "you" else "claude"
        d = save(proj, name, raw, by=by) if by == "claude" else d
        print(summary(d))
        missing = [s["n"] for s in d["shots"] if not s.get("see")]
        if missing:
            print("These shots don't say what you see yet: " + ", ".join(map(str, missing)))
        m = d["music"]
        if m.get("song") and not (m.get("license") and m.get("checked")):
            print("The song's terms aren't written down yet (music.license, credit, claim_risk, checked). Check them before the build.")
        print("Give them this link: " + link(proj, name))
    elif what == "status":
        print(f"{name} is {d['status']}" + (f" (OK'd {d['ok_at']})" if d.get("ok_at") else "") + f", {len(d['shots'])} shots, {clock(total(d))}.")
        for c in changes(d):
            print("  " + c)
        if d.get("note"):
            print("  Their note: " + d["note"])
        if d["status"] != "ok":
            print("Don't build yet: it isn't OK'd.")
    elif what == "ok":
        d["status"] = "ok"
        save(proj, name, d, by="you")
        print(f"{name} is OK'd. Build it shot by shot from this storyboard.")
    elif what == "credits":
        print(credits(d) or "No credit is needed for this video's music.")


if __name__ == "__main__":
    main()
