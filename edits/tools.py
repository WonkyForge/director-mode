"""Where the helper programs are: ffmpeg, whisper (speech to words), the render browser, the optional voice splitter and voice clean-up, and claude.
Looks in the editor's own .tools folder first (setup.py puts things there), then the usual Mac places.
Importing this also adds those places to PATH, so every script and anything it starts can find them.
AVE_ONLY_OWN_TOOLS=1 (for testing setup.py) skips the usual Mac places, as if this were a new Mac."""
import os, pathlib, shutil, sys

APP = pathlib.Path(__file__).resolve().parent.parent
TOOLS = APP / ".tools"
HOME = pathlib.Path.home()
ONLY_OWN = bool(os.environ.get("AVE_ONLY_OWN_TOOLS"))
OWN = [TOOLS / "bin", TOOLS / "env" / "bin"]
PLACES = OWN if ONLY_OWN else OWN + [pathlib.Path("/opt/homebrew/bin"), pathlib.Path("/usr/local/bin"), HOME / ".local" / "bin"]

_path = os.environ.get("PATH", "/usr/bin:/bin:/usr/sbin:/sbin").split(os.pathsep)
if ONLY_OWN:
    _path = [p for p in _path if p in ("/usr/bin", "/bin", "/usr/sbin", "/sbin")]
os.environ["PATH"] = os.pathsep.join([str(p) for p in PLACES if str(p) not in _path] + _path)

# The render browser, when setup.py installed it inside the editor folder
if (TOOLS / "browsers").exists():
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", str(TOOLS / "browsers"))


def find(name):
    return shutil.which(name)


def ffmpeg():
    return find("ffmpeg") or "ffmpeg"


def whisper():
    return find("whisper-cli") or "whisper-cli"


def whisper_model():
    """The speech-to-words model file, or None if it isn't set up."""
    places = [TOOLS / "whisper-model.bin"]
    if not ONLY_OWN:
        places.append(HOME / ".local" / "share" / "whisper-models" / "ggml-small.en.bin")
    for f in places:
        if f.exists():
            return f
    return None


def render_python():
    """The Python that has Playwright (draws titles and words for the finished video)."""
    places = [TOOLS / "env" / "bin" / "python", TOOLS / "venv" / "bin" / "python"]
    if not ONLY_OWN:
        places.append(HOME / ".venvs" / "playwright" / "bin" / "python")
    for f in places:
        if f.exists():
            return str(f)
    return sys.executable


def listen_python():
    """The Python with the song listener's parts (edits/listen.py), or None if setup hasn't added it."""
    f = TOOLS / "listen" / "bin" / "python"
    return str(f) if f.exists() else None


def clean_python():
    """The Python with the voice clean-up (edits/clean.py), or None if it hasn't been added. Optional."""
    places = [TOOLS / "clean" / "bin" / "python"]
    if not ONLY_OWN:
        places.append(HOME / ".venvs" / "voice-clean" / "bin" / "python")
    for f in places:
        if f.exists():
            return str(f)
    return None


def voice_python():
    """The Python with the voice and music splitter (edits/voice.py), or None if it hasn't been added. Optional."""
    places = [TOOLS / "voice" / "bin" / "python"]
    if not ONLY_OWN:
        places.append(HOME / ".venvs" / "demucs" / "bin" / "python")
    for f in places:
        if f.exists():
            return str(f)
    return None


def claude():
    return find("claude") or str(HOME / ".local" / "bin" / "claude")


if __name__ == "__main__":  # used by transcribe.sh and app/make-app.sh
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    print({"model": whisper_model() or "", "python": render_python(), "path": os.environ["PATH"]}.get(what, ""))
