"""Put a project away small, and get it ready to edit again (2026-12-04).

"Done with this project" (archive):
  - keeps only the photos and videos the project's videos use (and a photo's Live clip, if it has one)
  - moves the rest of Originals to the Mac Trash, in one folder (they're still wherever they came from, like Google Photos)
  - copies the songs the videos use into Originals/Songs used, so the project works without your music folder
  - deletes .helper (previews and render pieces: all rebuildable)
  - keeps Videos, Finished and .project (transcripts, chats, saved copies)
Reopening an archived project rebuilds the previews (about 10 minutes), then it's editable again.

Run by hand:  python3 edits/archive.py plan|archive|ready "<project folder>"
"""
import json, os, pathlib, shutil, subprocess, sys, datetime

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import paths

PHOTO_EXT = (".heic", ".jpg", ".jpeg", ".png")


def size_of(path):
    """Bytes used by a file or folder (what Finder shows)."""
    path = pathlib.Path(path)
    if not path.exists():
        return 0
    if path.is_file():
        return path.stat().st_size
    out = subprocess.run(["du", "-sk", str(path)], capture_output=True, text=True).stdout.split()
    return int(out[0]) * 1024 if out else 0


def used(p):
    """Which originals and which songs the project's videos use."""
    files, songs = set(), set()
    import build as B  # the built-in Apple Loops songs aren't files, so they need no copy
    for name in p.video_names():
        try:
            v = json.loads((p.videos / f"{name}.json").read_text())
        except ValueError:
            raise SystemExit(f"{name}.json has a mistake in it, so nothing was archived")
        for it in v.get("items", []):
            if it.get("src"):
                files.add(it["src"].rsplit("@", 1)[0] if it.get("freeze") else it["src"])  # a freeze frame uses its clip
            for o in it.get("overlays") or []:
                if o.get("src"):
                    files.add(o["src"])
        for pc in v.get("pieces") or []:  # 2.0: pictures on the Over rows
            if pc.get("src"):
                files.add(pc["src"])
        mus = v.get("music") or {}
        for c in mus.get("clips") or []:
            if c.get("song"):
                songs.add(c["song"])
        for k in ("track", "song"):
            if mus.get(k):
                songs.add(mus[k])
        for it in v.get("items", []):
            if it.get("song"):
                songs.add(it["song"])
    for f in list(files):  # a photo's Live Photo clip (IMG_0168.HEIC goes with IMG_0168.MP4)
        if f.lower().endswith(PHOTO_EXT):
            for ext in (".MP4", ".mp4", ".MOV", ".mov"):
                if (p.media / (pathlib.Path(f).stem + ext)).exists():
                    files.add(pathlib.Path(f).stem + ext)
    return files, {s for s in songs if s not in B.SONGS}


def plan(p):
    """What archiving would do, in numbers, so the editor can ask first."""
    files, songs = used(p)
    originals = [f for f in p.media.iterdir() if f.is_file()] if p.media.exists() else []
    keep = [f for f in originals if f.name in files]
    drop = [f for f in originals if f.name not in files]
    missing_songs = [s for s in songs if not paths.find_song(p, s)]
    return {
        "project": p.name,
        "keep_count": len(keep), "keep_bytes": sum(f.stat().st_size for f in keep),
        "trash_count": len(drop), "trash_bytes": sum(f.stat().st_size for f in drop),
        "helper_bytes": size_of(p.work),
        "finished_bytes": size_of(p.out),
        "songs": len(songs), "missing_songs": missing_songs,
        "now_bytes": size_of(p.root),
    }


def archive(p):
    files, songs = used(p)
    today = datetime.date.today().isoformat()
    before = size_of(p.root)
    # 1. Songs used get copied in first, so nothing is lost if a later step stops partway.
    copied = 0
    for s in sorted(songs):
        src = paths.find_song(p, s)
        if src and p.songs.resolve() not in src.parents:
            dest = p.songs / s
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dest)
            copied += 1
    # 2. Originals the videos don't use go to the Trash, together in one folder.
    drop = [f for f in p.media.iterdir() if f.is_file() and f.name not in files]
    if drop:
        bin_ = pathlib.Path.home() / ".Trash" / f"{p.name} unused originals (archived {today})"
        n = 2
        while bin_.exists():
            bin_ = bin_.with_name(f"{p.name} unused originals (archived {today}) {n}")
            n += 1
        bin_.mkdir(parents=True)
        for f in drop:
            shutil.move(str(f), str(bin_ / f.name))
    # 3. Rebuildable helper files go away for good.
    shutil.rmtree(p.work, ignore_errors=True)
    after = size_of(p.root)
    p.save_info(status="archived", archived=today, size_before=before, size_after=after)
    return {"ok": True, "trashed": len(drop), "songs_copied": copied, "before": before, "after": after}


def ready(p):
    """Get an archived project ready to edit again: rebuild previews, thumbnails and the library."""
    env = {**os.environ, "AVE_PROJECT": str(p.root)}
    p.work.mkdir(parents=True, exist_ok=True)
    log = open(p.work / "getting-ready.log", "w")
    editor = paths.APP / "editor"
    for script in ("prepare_live.py", "prepare.py"):
        r = subprocess.run([sys.executable, str(editor / script)], env=env, cwd=paths.APP, stdout=log, stderr=subprocess.STDOUT)
        if r.returncode != 0:
            return False
    p.save_info(status="active", reopened=datetime.date.today().isoformat())
    return True


if __name__ == "__main__":
    what, folder = sys.argv[1], paths.Project(sys.argv[2])
    if what == "plan":
        print(json.dumps(plan(folder), indent=1))
    elif what == "archive":
        print(json.dumps(archive(folder), indent=1))
    elif what == "ready":
        print("ready" if ready(folder) else "failed")
