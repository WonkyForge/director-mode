"""Where everything lives (2026-12-04).

The editor app (this folder) holds only the code. Your work lives in "My Video Projects"
(in your Movies folder unless settings.json says otherwise), one folder per project:

  Summer at the Lake/
    Originals/     your photos and videos, never changed (plus "Songs used" once it's archived)
    Videos/        one small edit file per video (video1.json, video2.json ...)
    Finished/      the finished videos
    .helper/       previews and render pieces. Hidden. All of it can be rebuilt, so deleting it is always safe.
    .project/      small things worth keeping: project info, transcripts, chats with Claude, saved copies. Hidden.

Everything a project needs is inside its one folder (no links to other places), so the folder can be moved
(for example to an external drive) and still work.
Which project is open: the AVE_PROJECT setting for scripts, otherwise the one opened last.
"""
import json, os, pathlib, datetime, re

APP = pathlib.Path(__file__).resolve().parent.parent
import settings as S

HOME = S.PROJECTS
LAST = HOME / ".last-opened.txt"


class Project:
    def __init__(self, root):
        self.root = pathlib.Path(root)
        self.name = self.root.name
        self.media = self.root / "Originals"
        self.videos = self.root / "Videos"
        self.out = self.root / "Finished"
        self.work = self.root / ".helper"
        self.keep = self.root / ".project"
        self.transcripts = self.keep / "transcripts"
        self.songs = self.media / "Songs used"
        self.info_file = self.keep / "project.json"

    def make(self):
        for d in (self.media, self.videos, self.out, self.work, self.transcripts):
            d.mkdir(parents=True, exist_ok=True)
        return self

    def info(self):
        try:
            return json.loads(self.info_file.read_text())
        except (OSError, ValueError):
            return {}

    def save_info(self, **changes):
        d = self.info()
        d.update(changes)
        self.keep.mkdir(parents=True, exist_ok=True)
        self.info_file.write_text(json.dumps(d, ensure_ascii=False, indent=1))
        return d

    @property
    def status(self):
        return self.info().get("status", "active")

    def video_names(self):
        def num(p):
            m = re.search(r"\d+", p.stem)
            return (int(m.group()) if m else 0, p.stem)
        return [p.stem for p in sorted(self.videos.glob("video*.json"), key=num)]

    def finished_file(self, name):
        """The finished video for videoN, named after its title (remembered in .project/finished.json)."""
        f = self.keep / "finished.json"
        names = json.loads(f.read_text()) if f.exists() else {}
        return self.out / names[name] if name in names else None

    def remember_finished(self, name, filename):
        f = self.keep / "finished.json"
        names = json.loads(f.read_text()) if f.exists() else {}
        names[name] = filename
        f.write_text(json.dumps(names, ensure_ascii=False, indent=1))


def all_projects():
    HOME.mkdir(parents=True, exist_ok=True)
    return [Project(d) for d in sorted(HOME.iterdir(), key=lambda d: d.name.lower())
            if d.is_dir() and not d.name.startswith(".")]


def clean_name(title):
    name = "".join(c for c in title if c not in '/:\\*?"<>|').strip().strip(".")
    return name[:80] or "New Project"


def new_video(p, title="My new video"):
    """Add an empty video to a project. Returns its name (video1, video2 ...)."""
    p.videos.mkdir(parents=True, exist_ok=True)
    n = 1
    while (p.videos / f"video{n}.json").exists():
        n += 1
    name = f"video{n}"
    (p.videos / f"{name}.json").write_text(json.dumps({"name": name, "title": title, "version": 1, "notes": "",
                                                        "music": {"volume": 0.85, "duck": True, "clips": []}, "items": []}, indent=1))
    return name


SHAPE_NAMES = {"wide": "Wide", "tall": "Tall", "square": "Square"}


def shape_copy(p, name, shape):
    """The Wide, Tall or Square version of a video (2026-12-04). Each shape is its own copy, linked by "shape_of"
    to the video it came from. Returns (name, made): the one that already exists, or a new copy (pictures centered)."""
    import re
    src = json.loads((p.videos / f"{name}.json").read_text())
    family = src.get("shape_of") or name
    for v in sorted(p.videos.glob("*.json")):
        try:
            d = json.loads(v.read_text())
        except Exception:
            continue
        if (d.get("shape") or "wide") == shape and (d.get("shape_of") or v.stem) == family:
            return v.stem, False
    n = 1
    while (p.videos / f"video{n}.json").exists():
        n += 1
    new = f"video{n}"
    base = re.sub(r" \((Wide|Tall|Square)\)$", "", src.get("title") or name)
    d = {**src, "name": new, "title": f"{base} ({SHAPE_NAMES[shape]})", "shape": shape, "shape_of": family, "version": 1}
    (p.videos / f"{new}.json").write_text(json.dumps(d, indent=1, ensure_ascii=False))
    return new, True


def new_project(title):
    name = clean_name(title)
    root, n = HOME / name, 2
    while root.exists():
        root, n = HOME / f"{name} {n}", n + 1
    p = Project(root).make()
    p.save_info(title=title, status="active", created=datetime.date.today().isoformat())
    new_video(p, "My first video")
    return p


def set_current(p):
    HOME.mkdir(parents=True, exist_ok=True)
    LAST.write_text(str(p.root))


def current():
    if os.environ.get("AVE_PROJECT"):
        return Project(os.environ["AVE_PROJECT"])
    try:
        p = Project(LAST.read_text().strip())
        if p.root.is_dir():
            return p
    except OSError:
        pass
    ps = all_projects()
    p = next((x for x in ps if x.status == "active"), ps[0] if ps else None) or new_project("My First Project")
    set_current(p)
    return p


def find_song(p, name):
    """A song from your music folder, or the copy kept inside an archived project (Originals/Songs used)."""
    for base in (S.MUSIC, p.songs):
        f = (base / name).resolve()
        if base.resolve() in f.parents and f.exists():
            return f
    return None
