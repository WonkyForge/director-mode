"""Take the room echo and hiss out of a talking video's sound. An optional step: only when the person asks.

  AVE_PROJECT="<project folder>" python3 edits/clean.py "<file in Originals>"            light clean-up (the usual pick)
  AVE_PROJECT="<project folder>" python3 edits/clean.py "<file in Originals>" strong     stronger, can sound thinner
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


def clean_voice(src, strength=0.1):
    """Make the clean-voice copy of one video or sound file. Returns the new file."""
    src = pathlib.Path(src)
    if not src.exists():
        raise FileNotFoundError(f"Can't find {src}")
    if src.stem.endswith(TAG):
        raise ValueError("That one is already a clean-voice copy.")
    ok, py = ready()
    if not ok:
        raise RuntimeError(NOT_READY)
    dest = src.with_name(src.stem + TAG + src.suffix)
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


def main():
    a = sys.argv[1:]
    if not a or a[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    if a[0] == "check":
        ok, note = ready()
        print("ready" if ok else f"not set up ({note}). {NOT_READY}")
        return 0 if ok else 1
    src = pathlib.Path(a[0]).expanduser()
    if not src.is_absolute():
        proj = os.environ.get("AVE_PROJECT")
        if not proj:
            print("Say which project: set AVE_PROJECT to the project folder, or give the file's full path.")
            return 1
        src = pathlib.Path(proj) / "Originals" / a[0]
    try:
        dest = clean_voice(src, STRENGTH.get(a[1] if len(a) > 1 else "light", 0.1))
    except (RuntimeError, FileNotFoundError, ValueError) as e:
        print(e)
        return 1
    print(f"DONE {dest}")
    print(f'To use it, change a clip\'s src from "{src.name}" to "{dest.name}" and keep its in and out. Then run editor/prepare.py so the editor can play it. Have the person listen before building on it.')
    return 0


if __name__ == "__main__":
    sys.exit(main())
