"""Start a video from a folder of photos and videos, in one step (2026-12-04). Claude runs this; see GUIDE.md.

  python3 edits/start.py "<folder>" [--project "<title>"] [--keep-open]

- With --project: makes that project (or uses it, if one has that name). Without: adds to the project open in the editor.
- Copies the photos and videos from the folder (and its subfolders) into the project's Originals. The folder itself is
  never changed. Songs go to your music folder. A file that's already there is skipped.
- Opens the project in the editor, then gets everything ready: thumbnails, previews, Live Photo clips, the library,
  and what's said in each video (transcripts). A big folder takes a while (about a minute per 20 videos).
"""
import argparse, json, os, pathlib, shutil, subprocess, sys, urllib.request, urllib.parse

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import paths, settings as S

VIDEO = {".mov", ".mp4", ".m4v"}
PHOTO = {".heic", ".jpg", ".jpeg", ".png"}
SONG = {".mp3", ".m4a", ".wav", ".aif", ".aiff"}


def say(*a):
    print(*a, flush=True)


def tell_editor(p):
    """If the editor is open, switch it to this project (it reloads by itself)."""
    try:
        q = urllib.parse.urlencode({"folder": p.name})
        urllib.request.urlopen(urllib.request.Request(f"http://localhost:{S.PORT}/api/open-project?{q}", method="POST"), timeout=5)
    except Exception:
        pass


def copy_in(src, dest_dir):
    dest = dest_dir / src.name
    if dest.exists():
        if dest.stat().st_size == src.stat().st_size:
            return False  # already there
        n = 2
        while (dest_dir / f"{src.stem} ({n}){src.suffix}").exists():
            n += 1
        dest = dest_dir / f"{src.stem} ({n}){src.suffix}"
    shutil.copy2(src, dest)
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("--project")
    ap.add_argument("--keep-open", action="store_true", help="don't switch the editor to this project (setup's sample)")
    a = ap.parse_args()
    folder = pathlib.Path(a.folder).expanduser()
    if not folder.is_dir():
        raise SystemExit(f"Can't find the folder {folder}")

    if a.project:
        match = [p for p in paths.all_projects() if p.name == paths.clean_name(a.project) or p.info().get("title") == a.project]
        p = match[0] if match else paths.new_project(a.project)
    else:
        p = paths.current()
    p.make()
    if not a.keep_open:
        paths.set_current(p)

    files = sorted(f for f in folder.rglob("*") if f.is_file() and not any(part.startswith(".") for part in f.relative_to(folder).parts))
    counts = {"videos": 0, "photos": 0, "songs": 0, "skipped": 0}
    for f in files:
        ext = f.suffix.lower()
        if ext in VIDEO or ext in PHOTO:
            new = copy_in(f, p.media)
            counts["videos" if ext in VIDEO else "photos"] += new
            counts["skipped"] += not new
        elif ext in SONG:
            counts["songs"] += copy_in(f, S.MUSIC)
    say(f"Copied into {p.root.name}: {counts['videos']} videos, {counts['photos']} photos"
        + (f", {counts['songs']} songs (to the music folder)" if counts["songs"] else "")
        + (f" ({counts['skipped']} were already there)" if counts["skipped"] else ""))

    if not a.keep_open:
        tell_editor(p)
    env = {**os.environ, "AVE_PROJECT": str(p.root)}
    app = paths.APP
    for step, cmd in (("Live Photo clips", [sys.executable, str(app / "editor" / "prepare_live.py")]),
                      ("thumbnails, previews and the library", [sys.executable, str(app / "editor" / "prepare.py")]),
                      ("what's said in each video", ["zsh", str(app / "transcribe.sh"), str(p.root)])):
        say(f"Getting {step} ready...")
        r = subprocess.run(cmd, cwd=app, env=env, capture_output=True, text=True)
        if r.returncode != 0:
            say(f"  That step had a problem: {(r.stderr or r.stdout).strip()[-400:]}")
    p.save_info(status="active")
    if not a.keep_open:
        tell_editor(p)
    lib = p.work / "library.json"
    n = json.loads(lib.read_text()) if lib.exists() else {"videos": [], "photos": []}
    say(f"READY. Project folder: {p.root}")
    say(f"Library: {len(n['videos'])} videos, {len(n['photos'])} photos (.helper/library.json). "
        f"Transcripts: .project/transcripts/. Videos to fill in: {', '.join(p.video_names())} (in Videos/).")


if __name__ == "__main__":
    main()
