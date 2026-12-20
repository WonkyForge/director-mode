"""Take the music out of a video's sound, leaving just the voice. An optional step: only when the person asks.

  AVE_PROJECT="<project folder>" python3 edits/voice.py "<file in Originals>"   make a voice-only copy
  python3 edits/voice.py check                                                   is the splitter set up?

For a finished video that already has music under the talking (a testimony being cut into Shorts, say).
It makes "<name> (voice only).<ext>" beside the original in Originals: the same picture, untouched, with only
the voice in its sound. Every time in it matches the original, so to use it, change a clip's `src` to the new
name and leave `in` and `out` alone. Then a fresh song can go under the whole video and play through the cuts.

The splitter is Demucs, a free open-source tool (MIT license). It runs on this Mac; nothing is uploaded.
It isn't part of the normal setup (about 1.5 GB). `python3 setup.py voice` adds it.
It's good, not perfect: loud music can leave a faint watery sound in the voice, so have the person listen.
"""
import os, pathlib, platform, shutil, subprocess, sys, tempfile

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import tools  # noqa: E402

TAG = " (voice only)"
NOT_READY = "The voice and music splitter isn't set up on this Mac. To add it (free, about 1.5 GB): python3 setup.py voice"


def ready():
    """(True, where) when the splitter can run, else (False, why)."""
    py = tools.voice_python()
    if not py:
        return False, "missing"
    r = subprocess.run([py, "-c", "import demucs, torch; print('OK')"], capture_output=True, text=True, timeout=180, env=env_for(py))
    return (True, py) if "OK" in r.stdout else (False, "not working yet")


def env_for(py):
    e = dict(os.environ)
    if str(tools.TOOLS) in py:  # the editor's own copy keeps its model inside the editor folder
        e.setdefault("TORCH_HOME", str(tools.TOOLS / "torch"))
    return e


def split(wav, out_dir, py):
    """Run the splitter on one sound file. Returns the voice file. Tries the Mac's graphics chip first (fast), then the plain way."""
    tries = (["-d", "mps"], ["-d", "cpu"]) if platform.machine() == "arm64" else (["-d", "cpu"],)
    last = ""
    for how in tries:
        r = subprocess.run([py, "-m", "demucs", "--two-stems=vocals", *how, "-o", str(out_dir), str(wav)], capture_output=True, text=True, env=env_for(py))
        got = list(pathlib.Path(out_dir).glob("*/*/vocals.wav"))
        if r.returncode == 0 and got:
            return got[0]
        last = (r.stderr or r.stdout)[-600:]
    raise RuntimeError("The splitter stopped:\n" + last)


def voice_only(src):
    """Make the voice-only copy of one video or sound file. Returns the new file."""
    src = pathlib.Path(src)
    if not src.exists():
        raise FileNotFoundError(f"Can't find {src}")
    if src.stem.endswith(TAG):
        raise ValueError("That one is already a voice-only copy.")
    ok, py = ready()
    if not ok:
        raise RuntimeError(NOT_READY)
    dest = src.with_name(src.stem + TAG + src.suffix)
    ff = tools.ffmpeg()
    with tempfile.TemporaryDirectory() as tmp:
        wav = pathlib.Path(tmp) / "sound.wav"
        r = subprocess.run([ff, "-v", "error", "-y", "-i", str(src), "-vn", "-af", "aresample=async=1:first_pts=0", "-ac", "2", "-ar", "44100", str(wav)]  # first_pts=0: if the sound starts late, pad it so times still match, capture_output=True, text=True)
        if r.returncode or not wav.exists():
            raise RuntimeError("Couldn't read the sound in that file:\n" + r.stderr[-400:])
        voice = split(wav, pathlib.Path(tmp) / "out", py)
        part = dest.with_name(dest.stem + ".part" + dest.suffix)
        has_picture = subprocess.run([ff, "-v", "error", "-i", str(src), "-map", "0:v:0", "-frames:v", "1", "-f", "null", "-"], capture_output=True).returncode == 0
        if has_picture:  # the picture is copied as it is; only the sound changes
            cmd = [ff, "-v", "error", "-y", "-i", str(src), "-i", str(voice), "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-shortest", str(part)]
        else:
            cmd = [ff, "-v", "error", "-y", "-i", str(voice), "-c:a", "aac", "-b:a", "256k", str(part.with_suffix(".m4a"))]
            part, dest = part.with_suffix(".m4a"), dest.with_suffix(".m4a")
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode or not part.exists():
            raise RuntimeError("Couldn't save the voice-only copy:\n" + r.stderr[-400:])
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
        dest = voice_only(src)
    except (RuntimeError, FileNotFoundError, ValueError) as e:
        print(e)
        return 1
    print(f"DONE {dest}")
    print(f'To use it, change a clip\'s src from "{src.name}" to "{dest.name}" and keep its in and out. Have the person listen before building on it.')
    return 0


if __name__ == "__main__":
    sys.exit(main())
