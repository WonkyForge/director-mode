"""Take the room echo and hiss out of a talking video's sound. An optional step: only when the person asks.

  AVE_PROJECT="<project folder>" python3 edits/clean.py "<file in Originals>"            light clean-up (the usual pick)
  AVE_PROJECT="<project folder>" python3 edits/clean.py "<file in Originals>" strong     stronger, can sound thinner ("(clean voice strong)")
  "<clean-up python>" edits/clean.py line "<file in Originals>" <in> <out>   re-clean one doubled line into a new copy
  python3 edits/clean.py check                                                             is the clean-up set up?

For a recording made in an echoey room or far from the microphone.
It makes "<name> (clean voice).<ext>" beside the original in Originals: the same picture, untouched, with the
cleaned voice in its sound. Every time in it matches the original, so to use it, change a clip's `src` to the new
name and leave `in` and `out` alone. Then run editor/prepare.py so the editor can play the new copy.

The cleaner is Resemble Enhance, a free open-source tool (MIT license). It runs on this Mac; nothing is uploaded.
It isn't part of the normal setup (about 1.7 GB). `python3 setup.py clean` adds it.
It takes about as long as the recording itself. It can take a little bass out of a voice, so have the person
listen to a short piece first. A good microphone close to the mouth still beats any clean-up.
"""
import os, pathlib, shutil, subprocess, sys, tempfile

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import tools  # noqa: E402

TAG = " (clean voice)"
NOT_READY = "The voice clean-up isn't set up on this Mac. To add it (free, about 1.7 GB): python3 setup.py clean"
STRENGTH = {"light": 0.1, "strong": 0.9}


def model_dir(py):
    return pathlib.Path(py).parent.parent / "model" / "enhancer_stage2"


def ready():
    """(True, where) when the clean-up can run, else (False, why)."""
    py = tools.clean_python()
    if not py:
        return False, "missing"
    if not (model_dir(py) / "ds" / "G" / "default" / "mp_rank_00_model_states.pt").exists():
        return False, "its model is missing"
    r = subprocess.run([py, "-c", "import resemble_enhance, torch; print('OK')"], capture_output=True, text=True, timeout=180)
    return (True, py) if "OK" in r.stdout else (False, "not working yet")


def split(wav, out_dir, py, strength=0.1):
    """Run the cleaner on one sound file. Returns the cleaned file."""
    out_dir = pathlib.Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / "clean.wav"
    r = subprocess.run([py, str(HERE / "clean_run.py"), str(wav), str(out), str(strength), str(model_dir(py))], capture_output=True, text=True)
    if r.returncode or not out.exists():
        raise RuntimeError("The clean-up stopped:\n" + (r.stderr or r.stdout)[-600:])
    return out


def clean_voice(src, strength=0.1, tag=TAG):
    """Make the clean-voice copy of one video or sound file. Returns the new file."""
    src = pathlib.Path(src)
    if not src.exists():
        raise FileNotFoundError(f"Can't find {src}")
    if base_name(src.name) != src.name:
        raise ValueError("That one is already a cleaned copy. Clean the original instead.")
    ok, py = ready()
    if not ok:
        raise RuntimeError(NOT_READY)
    dest = src.with_name(src.stem + tag + src.suffix)
    ff = tools.ffmpeg()
    with tempfile.TemporaryDirectory() as tmp:
        wav = pathlib.Path(tmp) / "sound.wav"
        r = subprocess.run([ff, "-v", "error", "-y", "-i", str(src), "-vn", "-af", "aresample=async=1:first_pts=0", "-ac", "1", "-ar", "44100", str(wav)], capture_output=True, text=True)  # first_pts=0: if the sound starts late, pad it so times still match
        if r.returncode or not wav.exists():
            raise RuntimeError("Couldn't read the sound in that file:\n" + r.stderr[-400:])
        voice = split(wav, pathlib.Path(tmp) / "out", py, strength)
        part = dest.with_name(dest.stem + ".part" + dest.suffix)
        has_picture = subprocess.run([ff, "-v", "error", "-i", str(src), "-map", "0:v:0", "-frames:v", "1", "-f", "null", "-"], capture_output=True).returncode == 0
        if has_picture:  # the picture is copied as it is; only the sound changes
            cmd = [ff, "-v", "error", "-y", "-i", str(src), "-i", str(voice), "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-shortest", str(part)]
        else:
            cmd = [ff, "-v", "error", "-y", "-i", str(voice), "-c:a", "aac", "-b:a", "256k", str(part.with_suffix(".m4a"))]
            part, dest = part.with_suffix(".m4a"), dest.with_suffix(".m4a")
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode or not part.exists():
            raise RuntimeError("Couldn't save the clean-voice copy:\n" + r.stderr[-400:])
        shutil.move(str(part), str(dest))
    return dest


STRONG_TAG = " (clean voice strong)"


def base_name(name):
    """The original a cleaned or voice-only copy came from: "a (clean voice).mov" -> "a.mov"."""
    import re
    p = pathlib.Path(name)
    return re.sub(r" \((clean voice( strong| \d+)?|voice only)\)$", "", p.stem) + p.suffix


def fix_line(clip_src, a, b, strength=0.1):
    """A line that the clean-up made sound doubled: clean just that stretch of the original on its own (it usually
    comes out right that way) and put it into a new copy of clip_src at the same time, so `in` and `out` stay the same.
    Returns the new file, "<original> (clean voice N)"."""
    import numpy as np, soundfile as sf
    clip_src = pathlib.Path(clip_src)
    orig = next(clip_src.parent.glob(glob_escape(pathlib.Path(base_name(clip_src.name)).stem) + ".*"), None)
    if not orig:
        raise FileNotFoundError("Can't find the original recording for " + clip_src.name)
    ok, py = ready()
    if not ok:
        raise RuntimeError(NOT_READY)
    ff = tools.ffmpeg()
    a0, b0 = max(0.0, a - 0.4), b + 0.4
    n = 2
    while (dest := clip_src.with_name(pathlib.Path(base_name(clip_src.name)).stem + f" (clean voice {n})" + clip_src.suffix)).exists():
        n += 1
    with tempfile.TemporaryDirectory() as tmp:
        t = pathlib.Path(tmp)
        for f, args in ((t / "line.wav", ["-ss", str(a0), "-t", str(b0 - a0), "-i", str(orig)]), (t / "all.wav", ["-i", str(clip_src)])):
            r = subprocess.run([ff, "-v", "error", "-y", *args, "-vn", "-af", "aresample=async=1:first_pts=0", "-ac", "1", "-ar", "44100", str(f)], capture_output=True, text=True)
            if r.returncode:
                raise RuntimeError("Couldn't read the sound:\n" + r.stderr[-400:])
        line = split(t / "line.wav", t / "out", py, strength)
        new, sr = sf.read(line, dtype="float64")
        allw, sr2 = sf.read(t / "all.wav", dtype="float64")
        if sr != sr2:
            subprocess.run([ff, "-v", "error", "-y", "-i", str(line), "-ar", str(sr2), str(t / "line2.wav")], check=True)
            new, sr = sf.read(t / "line2.wav", dtype="float64")
        if new.ndim > 1:
            new = new.mean(1)
        s0 = int(a0 * sr); k = min(len(new), len(allw) - s0); f = int(0.03 * sr)
        ramp = np.ones(k); ramp[:f] = np.linspace(0, 1, f); ramp[-f:] = np.linspace(1, 0, f)
        # the cleaned piece comes out a little quieter or louder than the rest: match its loudness first
        g = (np.sqrt((allw[s0:s0 + k] ** 2).mean()) + 1e-9) / (np.sqrt((new[:k] ** 2).mean()) + 1e-9) if clip_src.name != orig.name else 1.0
        allw[s0:s0 + k] = allw[s0:s0 + k] * (1 - ramp) + new[:k] * g * ramp
        sf.write(t / "mixed.wav", np.clip(allw, -1, 1), sr)
        part = dest.with_name(dest.stem + ".part" + dest.suffix)
        r = subprocess.run([ff, "-v", "error", "-y", "-i", str(clip_src), "-i", str(t / "mixed.wav"), "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy",
                            "-c:a", "aac", "-b:a", "256k", "-shortest", str(part)], capture_output=True, text=True)
        if r.returncode or not part.exists():
            raise RuntimeError("Couldn't save the fixed copy:\n" + r.stderr[-400:])
        shutil.move(str(part), str(dest))
    return dest


def glob_escape(s):
    import glob
    return glob.escape(s)


def main():
    a = sys.argv[1:]
    if not a or a[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    if a[0] == "check":
        ok, note = ready()
        print("ready" if ok else f"not set up ({note}). {NOT_READY}")
        return 0 if ok else 1
    line = a[0] == "line"
    if line:  # clean.py line "<file>" <in> <out>: fix one doubled line (runs in the clean-up's own Python)
        a = a[1:]
    src = pathlib.Path(a[0]).expanduser()
    if not src.is_absolute():
        proj = os.environ.get("AVE_PROJECT")
        if not proj:
            print("Say which project: set AVE_PROJECT to the project folder, or give the file's full path.")
            return 1
        src = pathlib.Path(proj) / "Originals" / a[0]
    if line:
        try:
            dest = fix_line(src, float(a[1]), float(a[2]))
        except (RuntimeError, FileNotFoundError, ValueError) as e:
            print(e)
            return 1
        print(f"DONE {dest}")
        return 0
    try:
        strong = len(a) > 1 and a[1] == "strong"
        dest = clean_voice(src, STRENGTH["strong" if strong else "light"], STRONG_TAG if strong else TAG)
    except (RuntimeError, FileNotFoundError, ValueError) as e:
        print(e)
        return 1
    print(f"DONE {dest}")
    print(f'To use it, change a clip\'s src from "{src.name}" to "{dest.name}" and keep its in and out. Then run editor/prepare.py so the editor can play it. Have the person listen before building on it.')
    return 0


if __name__ == "__main__":
    sys.exit(main())
