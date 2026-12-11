"""Get a project's photos and videos ready for the editor page (run once; safe to re-run, skips what's done).

- .helper/preview/<name>.mp4  small 960x540 normal-color copy of every video (browsers can't play the iPhone HDR files)
- .helper/thumbs/<file>.jpg   small picture of every photo and video for the library
- .helper/library.json       list of everything, in the order it was taken, with a few words from each talking clip
Originals are never touched.
"""
import json, subprocess, pathlib, re, sys, datetime, concurrent.futures as cf, shutil, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "edits"))
import paths, sdr
PROJ = paths.current()  # the open project (or AVE_PROJECT)
CLOCK = PROJ.info().get("clock_hours")  # optional: hours ahead of UTC where it was filmed (a trip abroad)
MEDIA, WORK = PROJ.media, PROJ.work
PREV, THUMB = WORK / "preview", WORK / "thumbs"
PREV.mkdir(parents=True, exist_ok=True)
THUMB.mkdir(parents=True, exist_ok=True)
PHOTO_EXT = {".heic", ".jpg", ".jpeg", ".png"}


def sh(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)


def probe(path):
    r = sh(["ffprobe", "-v", "quiet", "-show_entries", "format=duration:format_tags=creation_time", "-of", "json", str(path)])
    j = json.loads(r.stdout or "{}").get("format", {})
    return float(j.get("duration", 0) or 0), j.get("tags", {}).get("creation_time")


def preview(mov):
    out = PREV / (mov.stem + ".mp4")
    if out.exists():
        return out
    tmp = PREV / (mov.stem + ".tmp.mov")
    base = ["avconvert", "-s", str(mov), "-p", "Preset960x540", "-o", str(tmp), "--replace"]
    if sh(base).returncode != 0:
        sh(base + ["--disableSpatialConversion", "--disableMetadataFilter"])
    if tmp.exists():
        sh(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy",
            "-movflags", "+faststart", str(out)])
        tmp.unlink()
        sdr.fix(out, crf="20")  # a file Apple passed through still marked HDR
    th = THUMB / (mov.name + ".jpg")
    if out.exists() and not th.exists():
        sh(["ffmpeg", "-v", "error", "-y", "-ss", "0.5", "-i", str(out), "-frames:v", "1", "-vf", "scale=320:-2", str(th)])
    print("video", mov.name, "ok" if out.exists() else "FAILED", flush=True)
    return out


def photo_thumbs(photos):
    todo = [p for p in photos if not (THUMB / (p.name + ".jpg")).exists()]
    for i in range(0, len(todo), 40):
        batch = todo[i:i + 40]
        with tempfile.TemporaryDirectory() as d:
            sh(["qlmanage", "-t", "-s", "360", "-o", d] + [str(p) for p in batch])
            for p in batch:
                src = pathlib.Path(d) / (p.name + ".png")
                if src.exists():
                    sh(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "80", str(src), "--out", str(THUMB / (p.name + ".jpg"))])
        print("photos", min(i + 40, len(todo)), "/", len(todo), flush=True)


def main():
    """Safe to run again: only new files get work done."""
    files = sorted(p for p in MEDIA.iterdir() if p.is_file())
    # every video: iPhone .MOV, other .mp4 files and clips you drop in, but not the short Live Photo clips
    lj = WORK / "live.json"
    live = {v["clip"] for v in json.loads(lj.read_text()).values()} if lj.exists() else set()
    movs = [p for p in files if p.suffix.lower() in (".mov", ".mp4", ".m4v") and p.name not in live]
    photos = [p for p in files if p.suffix.lower() in PHOTO_EXT]
    dates = {}
    dfile = PROJ.keep / "dates.txt"  # optional photo dates worked out earlier (date|file name per line)
    if dfile.exists():
        for line in dfile.read_text().splitlines():
            if "|" in line:
                d, n = line.split("|", 1)
                dates[n] = d
    photo_thumbs(photos)
    with cf.ThreadPoolExecutor(3) as ex:
        list(ex.map(preview, movs))
    lib = {"videos": [], "photos": []}
    for m in movs:
        dur, ct = probe(m)
        when = ""
        if ct:
            t = datetime.datetime.fromisoformat(ct.replace("Z", "+00:00"))
            # the time where it was filmed: the project's "clock_hours" (hours ahead of UTC) if set, else this Mac's time zone
            t = t + datetime.timedelta(hours=CLOCK) if CLOCK is not None else t.astimezone()
            when = t.strftime("%m-%d %H:%M")
        words = ""
        srt = PROJ.transcripts / (m.name + ".srt")
        if srt.exists():
            words = " ".join(l for l in srt.read_text().splitlines() if l and not l[0].isdigit()).strip()[:220]
        lib["videos"].append({"name": m.name, "dur": round(dur, 2), "when": when, "words": words,
                              "ok": (PREV / (m.stem + ".mp4")).exists()})
    for p in photos:
        lib["photos"].append({"name": p.name, "when": dates.get(p.name, "")})
    for k in lib:
        lib[k].sort(key=lambda x: (x["when"] or "99", x["name"]))
    (WORK / "library.json").write_text(json.dumps(lib, ensure_ascii=False, indent=0))
    print("DONE", len(lib["videos"]), "videos", len(lib["photos"]), "photos")


if __name__ == "__main__":
    main()
