"""How much room projects take, and clearing what can be rebuilt.

A project's hidden .helper folder holds two kinds of things:
  - for editing: previews, thumbnails, sound waves, song previews (KEEP below). Rebuilding these takes minutes,
    so they stay while a project is active.
  - leftovers from making finished videos: render pieces, photo moves, title animations, full-size copies.
    Everything else in .helper. Clearing them only means the next "Make the video" takes a bit longer.

"Free up space" in My Projects clears the leftovers in every project. After each finished video, trim()
clears the pieces no video uses anymore, and anything not used for TRIM_DAYS.

Run by hand:  python3 edits/space.py report        (sizes, changes nothing)
              python3 edits/space.py free          (clear the leftovers in every project)
"""
import json, os, pathlib, shutil, sys, time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import paths
from archive import size_of

KEEP = {"preview", "thumbs", "photo_med", "waves", "music"}  # folders in .helper used while editing
TRIM_DAYS = 14
BIG_IN_VIDEO_FOLDER = ("no_music.mp4", "music.wav")  # made fresh on every render, so never needed afterward


def leftovers(p):
    """The folders in .helper that are only there to make finished videos."""
    if not p.work.exists():
        return []
    return [d for d in p.work.iterdir() if d.is_dir() and d.name not in KEEP]


def report():
    out = []
    for p in paths.all_projects():
        left = sum(size_of(d) for d in leftovers(p))
        out.append({"folder": p.name, "title": p.info().get("title") or p.name, "status": p.status,
                    "total": size_of(p.root), "originals": size_of(p.media), "finished": size_of(p.out),
                    "leftovers": left})
    return {"projects": out, "total": sum(x["total"] for x in out), "leftovers": sum(x["leftovers"] for x in out),
            "free_on_mac": shutil.disk_usage(str(paths.HOME)).free}


def free(skip=()):
    """Clear the leftovers in every project (except folders in skip, like one making a video right now)."""
    freed = 0
    for p in paths.all_projects():
        if str(p.root) in skip:
            continue
        for d in leftovers(p):
            freed += size_of(d)
            shutil.rmtree(d, ignore_errors=True)
    return freed


def reuse(f):
    """True if a remembered piece is there to use again. Marks it as just used, so trim() keeps it."""
    f = pathlib.Path(f)
    if not f.exists():
        return False
    try:
        os.utime(f)
    except OSError:
        pass
    return True


def trim(p, name, used_pieces):
    """After making videoN: remember which render pieces it used, then clear what nothing needs."""
    freed = 0
    wd = p.work / name
    wd.mkdir(parents=True, exist_ok=True)
    (wd / "used.json").write_text(json.dumps(sorted(pathlib.Path(s).name for s in used_pieces)))
    for f in BIG_IN_VIDEO_FOLDER:
        if (wd / f).exists():
            freed += (wd / f).stat().st_size
            (wd / f).unlink()
    # Render pieces: keep the ones any video's last finished version used
    keep = set()
    for v in p.video_names():
        try:
            keep |= set(json.loads((p.work / v / "used.json").read_text()))
        except (OSError, ValueError):
            pass
    seg = p.work / "segments"
    if seg.exists():
        for f in seg.iterdir():
            if f.is_file() and f.name not in keep:
                freed += f.stat().st_size
                f.unlink()
    # Everything else made for finished videos: clear what hasn't been used for a while
    old = time.time() - TRIM_DAYS * 86400
    names = set(p.video_names())
    for d in leftovers(p):
        if d.name == "segments" or d.name in names:
            continue
        for f in d.rglob("*"):
            if f.is_file() and f.stat().st_mtime < old:
                freed += f.stat().st_size
                f.unlink()
    return freed


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "report"
    if what == "free":
        print(f"Freed {free() / 1e9:.1f} GB")
    else:
        r = report()
        for x in r["projects"]:
            print(f"{x['title']}: {x['total'] / 1e9:.1f} GB (leftovers {x['leftovers'] / 1e9:.1f} GB)")
        print(f"All projects: {r['total'] / 1e9:.1f} GB, leftovers {r['leftovers'] / 1e9:.1f} GB, "
              f"free on this Mac {r['free_on_mac'] / 1e9:.0f} GB")
