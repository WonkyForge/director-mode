"""Picture sheets: see lots of photos and videos at once (2026-12-04). Claude runs this to pick the best moments.

  python3 edits/look.py [photos|videos|all] [--start 1] [--count 120] [--files "a.HEIC,b.MOV"]

Makes numbered sheets of small pictures (30 per sheet, 6 across), each labeled with its number, file name and date,
in .helper/sheets/, and prints which file is which number. Read the sheets to look. Videos show one frame.
Works on the project open in the editor (or AVE_PROJECT). Makes any missing small pictures as it goes.
"""
import argparse, json, os, pathlib, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import paths, tools

VIDEO = {".mov", ".mp4", ".m4v"}
PHOTO = {".heic", ".jpg", ".jpeg", ".png"}
COLS, ROWS, CELL = 6, 5, 240


def project():
    if os.environ.get("AVE_PROJECT"):
        return paths.Project(os.environ["AVE_PROJECT"])
    here = pathlib.Path.cwd()
    return paths.Project(here) if (here / "Originals").is_dir() else paths.current()


def small(p, thumbs):
    """The small picture for one file (from the library's thumbnails, or made now)."""
    t = thumbs / (p.name + ".jpg")
    if t.exists():
        return t
    thumbs.mkdir(parents=True, exist_ok=True)
    if p.suffix.lower() in VIDEO:
        subprocess.run([tools.ffmpeg(), "-v", "error", "-y", "-ss", "1", "-i", str(p), "-frames:v", "1",
                        "-vf", "scale=360:-2", str(t)], capture_output=True)
    else:
        subprocess.run(["sips", "-Z", "360", "-s", "format", "jpeg", str(p), "--out", str(t)], capture_output=True)
    return t if t.exists() else None


def sheet(cells, out):
    """cells: [(number, label, picture path)]. Pillow if it's there (labels on the sheet); otherwise ffmpeg (no labels)."""
    try:
        from PIL import Image, ImageDraw, ImageFont, ImageOps
        img = Image.new("RGB", (COLS * CELL, -(-len(cells) // COLS) * (CELL + 30)), (18, 19, 23))
        d = ImageDraw.Draw(img)
        try:
            font = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 15)
        except OSError:
            font = ImageFont.load_default()
        for i, (n, label, pic) in enumerate(cells):
            x, y = (i % COLS) * CELL, (i // COLS) * (CELL + 30)
            if pic:
                im = ImageOps.exif_transpose(Image.open(pic)).convert("RGB")
                im.thumbnail((CELL - 8, CELL - 8))
                img.paste(im, (x + (CELL - im.width) // 2, y + (CELL - im.height) // 2))
            d.text((x + 6, y + CELL + 4), f"{n}  {label}"[:30], fill=(242, 169, 59), font=font)
        img.save(out, quality=82)
        return True
    except ImportError:
        with tempfile.TemporaryDirectory() as tmp:
            for i, (_, _, pic) in enumerate(cells):
                dst = pathlib.Path(tmp) / f"{i:03d}.jpg"
                if pic:
                    dst.symlink_to(pic)
            subprocess.run([tools.ffmpeg(), "-v", "error", "-y", "-start_number", "0", "-i", f"{tmp}/%03d.jpg", "-vf",
                            f"scale={CELL}:{CELL}:force_original_aspect_ratio=decrease,pad={CELL}:{CELL}:(ow-iw)/2:(oh-ih)/2,tile={COLS}x{ROWS}",
                            "-frames:v", "1", str(out)], capture_output=True)
        return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("kind", nargs="?", default="all", choices=["photos", "videos", "all"])
    ap.add_argument("--start", type=int, default=1, help="first number to show")
    ap.add_argument("--count", type=int, default=120, help="how many to show (30 per sheet)")
    ap.add_argument("--files", default="", help="only these file names, comma-separated")
    a = ap.parse_args()
    p = project()
    lib = p.work / "library.json"
    dates = {}
    if lib.exists():
        L = json.loads(lib.read_text())
        dates = {x["name"]: x.get("when") or "" for x in L.get("videos", []) + L.get("photos", [])}
    live = json.loads((p.work / "live.json").read_text()) if (p.work / "live.json").exists() else {}
    live_clips = {v["clip"] for v in live.values()} if isinstance(live, dict) else set()
    exts = {"photos": PHOTO, "videos": VIDEO, "all": PHOTO | VIDEO}[a.kind]
    files = sorted(f for f in p.media.iterdir() if f.is_file() and f.suffix.lower() in exts and f.name not in live_clips)
    if a.files:
        want = {x.strip() for x in a.files.split(",")}
        files = [f for f in files if f.name in want]
    files.sort(key=lambda f: (dates.get(f.name) or "~", f.name))  # in the order things happened
    total = len(files)
    pick = files[a.start - 1:a.start - 1 + a.count]
    thumbs = p.work / "thumbs"
    with ThreadPoolExecutor(6) as ex:
        pics = list(ex.map(lambda f: small(f, thumbs), pick))
    out_dir = p.work / "sheets"
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("sheet_*.jpg"):
        old.unlink()
    per = COLS * ROWS
    labeled = True
    print(f"{total} {a.kind} in the project, in date order. Showing {a.start} to {a.start + len(pick) - 1}.")
    for s in range(0, len(pick), per):
        cells = []
        for i, (f, pic) in enumerate(zip(pick[s:s + per], pics[s:s + per])):
            n = a.start + s + i
            tag = "VIDEO " if f.suffix.lower() in VIDEO else ""
            cells.append((n, tag + (dates.get(f.name, "")[:5] + " " if dates.get(f.name) else "") + f.stem, pic))
        out = out_dir / f"sheet_{s // per + 1:02d}.jpg"
        labeled = sheet(cells, out) and labeled
        print(f"\n{out}")
        for n, label, _ in cells:
            print(f"  {n}: {pick[n - a.start].name}  {dates.get(pick[n - a.start].name, '')}")
    if not labeled:
        print("\n(The sheets have no labels: count left to right, top to bottom, 6 across.)")
    if a.start - 1 + len(pick) < total:
        print(f"\nMore: python3 \"{pathlib.Path(__file__).resolve()}\" {a.kind} --start {a.start + len(pick)}")


if __name__ == "__main__":
    main()
