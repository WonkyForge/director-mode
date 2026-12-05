"""Find the Live Photo clips (IMG_0168.HEIC goes with IMG_0168.MP4) and make small preview copies.

Run:  python3 editor/prepare_live.py
Makes work/preview/<stem>.live.mp4 and work/live.json ({"IMG_0168.HEIC": {"clip": "IMG_0168.MP4", "dur": 2.9}}).
"""
import json, pathlib, subprocess
from concurrent.futures import ThreadPoolExecutor

import sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "edits"))
import paths
PROJ = paths.current()  # the open project (or AVE_PROJECT)
MEDIA = PROJ.media
PREV = PROJ.work / "preview"
PREV.mkdir(parents=True, exist_ok=True)


def dur(p):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                         capture_output=True, text=True).stdout.strip()
    try:
        return round(float(out), 2)
    except ValueError:
        return 0


def one(pair):
    photo, clip = pair
    out = PREV / (clip.stem + ".live.mp4")
    if not out.exists():
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(clip), "-vf", "scale=-2:540,format=yuv420p", "-an",
                        "-c:v", "libx264", "-crf", "26", "-preset", "veryfast", str(out)], capture_output=True)
    return photo.name, {"clip": clip.name, "dur": dur(clip)}


pairs = []
for clip in sorted(MEDIA.glob("*.MP4")):
    for ext in (".HEIC", ".JPG", ".jpg", ".heic"):
        ph = clip.with_suffix(ext)
        if ph.exists():
            pairs.append((ph, clip))
            break

with ThreadPoolExecutor(6) as ex:
    found = dict(ex.map(one, pairs))
found = {k: v for k, v in found.items() if v["dur"] > 0.5}
(PROJ.work / "live.json").write_text(json.dumps(found, indent=1))
print(len(found), "photos have a Live clip")
