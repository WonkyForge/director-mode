"""Each person's own settings, read from settings.json next to README.md (copy settings.example.json to start).
Anything left out uses the default, so the editor works with no settings file at all."""
import json, os, pathlib
import tools  # noqa: F401  (finds ffmpeg, whisper and the rest)

ROOT = pathlib.Path(__file__).resolve().parent.parent
DEFAULTS = {
    "your_name": "",              # what Claude calls you in the Ask Claude box
    "music_folder": "music",      # your songs (mp3, m4a, wav, aif); a folder here, or a full path like ~/Music/For Videos
    "copy_to_downloads": True,    # also put each finished video in Downloads
    "projects_folder": "~/Movies/My Video Projects",  # where your projects live (one folder each)
}


def load():
    s = dict(DEFAULTS)
    f = ROOT / "settings.json"
    if f.exists():
        try:
            s.update(json.loads(f.read_text()))
        except ValueError:
            print("settings.json has a mistake in it, so the defaults are used for now")
    return s


S = load()
NAME = (S.get("your_name") or "").strip()
WHO = NAME or "the person you're working with"
MUSIC = (ROOT / pathlib.Path(S.get("music_folder") or "music").expanduser()).resolve()
MUSIC.mkdir(parents=True, exist_ok=True)
# AVE_PROJECTS_FOLDER (for tests) uses another projects folder without touching settings.json
PROJECTS = pathlib.Path(os.environ.get("AVE_PROJECTS_FOLDER") or S.get("projects_folder") or DEFAULTS["projects_folder"]).expanduser()
if not PROJECTS.is_absolute():
    PROJECTS = (ROOT / PROJECTS).resolve()
PORT = int(os.environ.get("AVE_PORT") or 4849)  # the editor's address is http://localhost:PORT (another port for tests)


# My style: your taste for every video, in every project, one short line each. Kept in
# my-style.txt next to README.md (private, never in save points). You change it in Settings; Claude adds to it too.
STYLE_FILE = ROOT / "my-style.txt"


def my_style():
    return STYLE_FILE.read_text().strip() if STYLE_FILE.exists() else ""


def save(changes):
    """Save Settings from the editor and use them right away."""
    global S, NAME, WHO, MUSIC
    f = ROOT / "settings.json"
    cur = json.loads(f.read_text()) if f.exists() else {}
    if "my_style" in changes:
        STYLE_FILE.write_text(changes.pop("my_style").strip() + "\n")
    cur.update({k: v for k, v in changes.items() if k in DEFAULTS})
    f.write_text(json.dumps(cur, indent=2, ensure_ascii=False) + "\n")
    S = load()
    NAME = (S.get("your_name") or "").strip()
    WHO = NAME or "the person you're working with"
    MUSIC = (ROOT / pathlib.Path(S.get("music_folder") or "music").expanduser()).resolve()
    MUSIC.mkdir(parents=True, exist_ok=True)
