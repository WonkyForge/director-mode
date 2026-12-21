"""Tiny local server for the Director page. Only listens on this Mac (127.0.0.1).

Run:  python3 editor/server.py      then open http://localhost:4849
Your projects live in My Video Projects (see edits/paths.py). The page edits one project at a time.
"""
import hashlib, html, json, os, re, sys, pathlib, subprocess, tempfile, shutil, datetime, threading, time, urllib.request
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs, unquote

ROOT = pathlib.Path(__file__).resolve().parent.parent  # the editor app
EDITOR = ROOT / "editor"
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css",
         ".json": "application/json", ".mp4": "video/mp4", ".jpg": "image/jpeg", ".png": "image/png", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".svg": "image/svg+xml", ".otf": "font/otf", ".ttf": "font/ttf", ".woff2": "font/woff2"}
lock = threading.Lock()
sys.path.insert(0, str(ROOT / "edits"))
import settings as S  # your name and music folder (settings.json)
import paths, archive, tools, space, pieces, storyboard, share, working
import build as B
PORT = S.PORT  # 4849, or AVE_PORT for tests

PROJ = MEDIA = WORK = EDITS = KEEP = MED = None


def use(p):
    """Open a project: everything below reads and writes inside its folder."""
    global PROJ, MEDIA, WORK, EDITS, KEEP, MED
    PROJ, MEDIA, WORK, EDITS, KEEP = p, p.media, p.work, p.videos, p.keep
    MED = WORK / "photo_med"
    p.make()
    MED.mkdir(parents=True, exist_ok=True)
    if not p.video_names():
        paths.new_video(p, "My first video")
    B.PROJ, B.MEDIA, B.WORK, B.OUT = p, p.media, p.work, p.out  # the music helper in build.py
    paths.set_current(p)


use(paths.current())
# ---------- Update notice: is a newer version on GitHub? ----------
# version.json holds this copy's version and a plain-words list of what each version added.
# The editor compares it with the one on GitHub (at most every 6 hours) and shows "Update ready".
VERSION_FILE = ROOT / "version.json"
UPDATE_CHECK = os.environ.get("AVE_UPDATE_CHECK") or "https://raw.githubusercontent.com/WonkyForge/director-mode/main/version.json"
_update = {"t": 0, "there": None}


def vnum(v):
    return tuple(int(x) for x in re.findall(r"\d+", str(v))) or (0,)


def update_info():
    try:
        here = json.loads(VERSION_FILE.read_text()).get("version", "0")
    except (OSError, ValueError):
        here = "0"
    now = time.time()
    if now - _update["t"] > (6 * 3600 if _update["there"] else 600):  # if offline, try again in 10 minutes
        _update["t"] = now
        try:
            with urllib.request.urlopen(UPDATE_CHECK, timeout=5) as r:
                _update["there"] = json.loads(r.read().decode())
        except Exception:
            pass  # no internet or GitHub is down: just no notice
    out = {"current": here}
    there = _update["there"]
    if there and vnum(there.get("version")) > vnum(here):
        out["latest"] = there.get("version")
        out["new"] = [c for c in there.get("changes", []) if vnum(c.get("version")) > vnum(here)][:8]
    return out


GETTING_READY = {}  # project folder -> {"state": "running"|"done"|"failed", "started": time}


WAVE_RATE = 50  # wave points per second


def sound_wave(src):
    """Loudness of a video's sound, WAVE_RATE points a second (0-255), from its small preview copy. Cached in work/waves."""
    stem = pathlib.Path(src).stem
    prev = safe(WORK / "preview", stem + ".mp4")
    out = WORK / "waves" / (stem + ".json")
    if out.exists() and out.stat().st_mtime >= prev.stat().st_mtime:
        return json.loads(out.read_text())
    sr = 8000
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(prev), "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"],
                         capture_output=True).stdout
    import array
    a = array.array("h"); a.frombytes(raw[: len(raw) // 2 * 2])
    n = sr // WAVE_RATE
    peaks = [max(map(abs, a[i:i + n]), default=0) for i in range(0, len(a), n)]
    top = max(peaks, default=0) or 1
    data = {"rate": WAVE_RATE, "peaks": [min(255, round(255 * (x / top) ** 0.6)) for x in peaks]}
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(data))
    return data


def song_wave(name):
    """Sound wave of a song (same shape as sound_wave) plus its length in seconds. Cached in work/waves."""
    src = paths.find_song(PROJ, name)
    if not src:
        raise ValueError("song not found")
    out = WORK / "waves" / ("song_" + hashlib.md5(name.encode()).hexdigest()[:12] + ".json")
    if out.exists() and out.stat().st_mtime >= src.stat().st_mtime:
        return json.loads(out.read_text())
    sr = 8000
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(src), "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"],
                         capture_output=True).stdout
    import array
    a = array.array("h"); a.frombytes(raw[: len(raw) // 2 * 2])
    n = sr // WAVE_RATE
    peaks = [max(map(abs, a[i:i + n]), default=0) for i in range(0, len(a), n)]
    top = max(peaks, default=0) or 1
    data = {"rate": WAVE_RATE, "peaks": [min(255, round(255 * (x / top) ** 0.6)) for x in peaks], "dur": len(a) / sr}
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(data))
    return data


def safe(base, name):
    p = (base / name).resolve()
    if base.resolve() not in p.parents and p != base.resolve():
        raise ValueError("bad path")
    return p


def photo_med(name):
    """1600 px upright JPG of a photo (made the first time it's asked for)."""
    out = MED / (name + ".jpg")
    if not out.exists() and "@" in name:  # a freeze frame: "clip.MOV@3.25" is that clip's picture 3.25 s in
        clip, at = name.rsplit("@", 1)
        prev = safe(WORK / "preview", pathlib.Path(clip).stem + ".mp4")
        subprocess.run([tools.ffmpeg(), "-v", "error", "-y", "-ss", str(float(at)), "-i", str(prev if prev.exists() else safe(MEDIA, clip)),
                        "-frames:v", "1", "-q:v", "3", str(out)], capture_output=True)
        return out
    if not out.exists():
        src = safe(MEDIA, name)
        with lock, tempfile.TemporaryDirectory() as d:
            subprocess.run(["qlmanage", "-t", "-s", "1600", "-o", d, str(src)], capture_output=True)
            png = pathlib.Path(d) / (name + ".png")
            if png.exists():
                subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "85", str(png), "--out", str(out)],
                               capture_output=True)
    return out


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send_file(self, path):
        if not path.exists():
            return self.send_error(404)
        size = path.stat().st_size
        ctype = TYPES.get(path.suffix.lower(), "application/octet-stream")
        rng = self.headers.get("Range")
        start, end = 0, size - 1
        if rng:
            m = re.match(r"bytes=(\d*)-(\d*)", rng)
            if m:
                if m.group(1):
                    start = int(m.group(1))
                    end = int(m.group(2)) if m.group(2) else size - 1
                else:
                    start = size - int(m.group(2))
            end = min(end, size - 1)
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Cache-Control", "no-cache" if path.suffix in (".html", ".js", ".css", ".json") else "max-age=3600")
        self.end_headers()
        try:
            with open(path, "rb") as f:
                f.seek(start)
                left = end - start + 1
                while left > 0:
                    chunk = f.read(min(1 << 20, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def send_json(self, obj, code=200):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def send_note(self, code, words):
        """A plain page for a link that can't be opened, with a way back (the app's window has no back button)."""
        b = ("<!doctype html><meta charset=utf-8><title>Director</title><body style=\"font:18px/1.5 -apple-system,sans-serif;"
             "background:#16181d;color:#e8eaf0;padding:60px 40px\"><p>" + html.escape(words) + "</p>"
             "<p><a href=\"/\" style=\"color:#FFD23F\">&lsaquo; Back to Director</a></p>").encode()
        self.send_response(code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        p = unquote(u.path)
        try:
            if p == "/open":  # a link that opens a project (and a video in it): /open?folder=<project folder>&p=<video>
                folder = q.get("folder", [""])[0]
                video = q.get("p", [""])[0]
                match = [x for x in paths.all_projects() if x.name == folder]
                if not match or (video and not re.fullmatch(r"[\w-]+", video)):
                    return self.send_note(404, "That project isn't in My Video Projects.")
                if PROJ is None or match[0].root != PROJ.root:
                    if any(r["proc"].poll() is None for r in RENDERS.values()):
                        return self.send_note(409, "A video is still being made. Try again when it's done.")
                    with lock:
                        use(match[0])
                    if PROJ.status == "archived":
                        start_ready()
                self.send_response(302)
                self.send_header("Location", "/" + ("?p=" + video if video else ""))
                self.end_headers()
                return
            if p == "/changes":  # shared changes: ones built into Director, and ones sent here (edits/share.py)
                return self.send_file(EDITOR / "changes.html")
            if p == "/api/changes":
                return self.send_json({"changes": share.cards(), "kinds": share.KINDS})
            if p.startswith("/changes/file/"):  # a shared change's demo clip or poster
                parts = p[len("/changes/file/"):].split("/")
                if len(parts) == 3 and parts[0] in ("in", "inbox") and parts[2] in ("demo.mp4", "poster.jpg"):
                    base = share.PAGE if parts[0] == "in" else share.INBOX
                    try:
                        return self.send_file(safe(base, parts[1] + "/" + parts[2]))
                    except ValueError:
                        pass
                return self.send_error(404)
            if p == "/storyboard":  # the shot list a person reads and OKs before a video is built (edits/storyboard.py)
                return self.send_file(EDITOR / "storyboard.html")
            if p == "/api/storyboard":  # every storyboard in a project (the open one unless "folder" names another)
                sp = storyboard_project(q)
                if sp is None:
                    return self.send_error(404, "That project isn't in My Video Projects.")
                boards = [b for b in (storyboard.load(sp, n) for n in storyboard.names(sp)) if b]
                for b in boards:
                    b["changes"] = storyboard.changes(b)
                # "videos" lets the page's Back link open a video that really is in this project
                return self.send_json({"project": sp.name, "folder": sp.root.name, "videos": sp.video_names(), "boards": boards})
            if p == "/api/storyboard-frame":  # a small picture of one moment, for a shot on the storyboard page
                sp = storyboard_project(q)
                pic = sp and storyboard.frame(sp, q.get("src", [""])[0], float(q.get("t", ["0"])[0] or 0))
                return self.send_file(pic) if pic else self.send_error(404)
            if p in ("/", "/index.html"):
                return self.send_file(EDITOR / "index.html")
            if p in ("/app.js", "/style.css", "/favicon.svg", "/titles.js", "/engine.js", "/cover-blank.svg", "/credits.html"):
                return self.send_file(EDITOR / p[1:])
            if p.startswith("/sounds/") and "/" not in p[8:] and (p.endswith(".mp3") or p.endswith(".json")):  # the free sounds that come with the app
                return self.send_file(EDITOR / "sounds" / p[8:])
            if p.startswith("/fonts/") and "/" not in p[7:] and p.endswith((".otf", ".ttf", ".woff2")):
                return self.send_file(EDITOR / "fonts" / p[7:])
            if p.startswith("/media/preview/"):
                return self.send_file(safe(WORK / "preview", p[len("/media/preview/"):]))
            if p.startswith("/media/thumb/"):
                return self.send_file(safe(WORK / "thumbs", p[len("/media/thumb/"):]))
            if p.startswith("/media/photo/"):
                return self.send_file(photo_med(p[len("/media/photo/"):-4]))
            if p.startswith("/media/music/"):
                return self.send_file(safe(WORK / "music", p[len("/media/music/"):]))
            if p == "/api/update":  # is there a newer version of the editor? (the Update ready button)
                return self.send_json(update_info())
            if p == "/api/words":  # the time of every word said in a video (2.0 captions); made the first time
                import words
                return self.send_json({"words": words.get(PROJ, q.get("src", [""])[0])})
            if p == "/api/place":  # where a place is (2.0 maps): the town list, then one saved online lookup
                import places
                return self.send_json({"place": places.find(q.get("q", [""])[0], PROJ)})
            if p.startswith("/maps/") and p[6:] in ("outlines.js", "CREDITS.md"):  # map outlines that come with the app
                return self.send_file(EDITOR / "maps" / p[6:])
            if p == "/api/library":
                return self.send_file(WORK / "library.json")
            if p == "/api/wave":  # sound wave of a video, so you can see where the talking and the quiet are
                if q.get("song"):  # ...or of a song in the music folder (for the music pieces on the timeline)
                    return self.send_json(song_wave(q["song"][0]))
                return self.send_json(sound_wave(q.get("src", [""])[0]))
            if p == "/api/live":  # which photos have a Live Photo clip
                f = WORK / "live.json"
                return self.send_file(f) if f.exists() else self.send_json({})
            if p == "/api/project":
                name = q.get("name", ["video1"])[0]
                f = safe(EDITS, name + ".json")
                if not f.exists():
                    return self.send_error(404)
                with lock:
                    ver = str(f.stat().st_mtime_ns)
                    try:
                        # 2.0: words and pictures on top are "pieces". A 1.x file (or words Claude wrote the old way)
                        # is turned into pieces and saved that way right away, so every reader sees the same pieces.
                        proj, conv = pieces.convert_file(f, KEEP / "history")
                    except json.JSONDecodeError:  # caught it halfway through being written; the editor asks again
                        return self.send_json({"busy": True}, 503)
                    if conv and str(f.stat().st_mtime_ns) == ver:
                        f.write_text(json.dumps(proj, ensure_ascii=False, indent=1))
                        ver = str(f.stat().st_mtime_ns)
                return self.send_json({"version": ver, "project": proj})
            if p == "/api/autocolor":  # "Auto fix" button: gentle color settings from a few frames
                return self.send_json(auto_color(q.get("src", [""])[0], float(q.get("a", ["0"])[0]), float(q.get("b", ["0"])[0])))
            if p == "/api/voice":  # the Voice section: which cleaned copies exist, what's running, what's set up
                return self.send_json(voice_info(q.get("src", [""])[0]))
            if p == "/api/version":  # the editor asks this every second to see if anyone else changed the file
                f = safe(EDITS, q.get("name", ["video1"])[0] + ".json")
                return self.send_json({"version": str(f.stat().st_mtime_ns) if f.exists() else "", "project": PROJ.name,
                                       "claude": working.now(PROJ.work), "code": code_stamp()})
            if p == "/api/projects":  # the videos in the open project
                return self.send_json(PROJ.video_names())
            if p == "/api/cover":  # a small picture for a video (or a whole project) in My Projects
                return self.send_file(cover(q.get("folder", [""])[0], q.get("video", [""])[0]) or (EDITOR / "cover-blank.svg"))
            if p == "/api/myprojects":  # every project in My Video Projects
                return self.send_json(my_projects())
            if p == "/api/space":  # how much room the projects take, and how much "Free up space" would clear
                return self.send_json(space.report())
            if p == "/api/archive-plan":  # what "Done with this project" would keep and clear
                return self.send_json(archive.plan(PROJ))
            if p == "/api/ready":  # is the open project ready to edit? (an archived one is rebuilt first)
                return self.send_json(ready_status())
            if p.startswith("/media/lib/"):
                return self.send_file(paths.find_song(PROJ, p[len("/media/lib/"):]) or (WORK / "missing"))
            if p == "/api/music":
                import build as B
                song = q.get("song", ["Road Trip Summer"])[0]
                length = max(10, int(float(q.get("len", ["600"])[0])) + 5)
                fname = "".join(c for c in song if c.isalnum()) + f"_{length}.wav"
                out = WORK / "music" / fname
                if not out.exists():
                    with lock:
                        B.music(length, out, song)
                return self.send_json({"url": "/media/music/" + fname, "songs": list(B.SONGS)})
            if p == "/api/settings":  # Settings (the gear): what's set now
                return self.send_json({"your_name": S.NAME, "music_folder": str(S.MUSIC),
                                       "copy_to_downloads": bool(S.S.get("copy_to_downloads", True)), "my_style": S.my_style()})
            if p == "/api/render":
                return self.send_json(render_status(q.get("name", ["video1"])[0]))
            if p == "/api/smaller":
                return self.send_json(SMALLER.get((str(PROJ.root), q.get("name", ["video1"])[0]), {}))
            if p == "/api/chat":
                f = KEEP / f"chat_{q.get('name', ['video1'])[0]}.json"
                return self.send_json(json.loads(f.read_text()).get("log", []) if f.exists() else [])
            if p == "/api/beats":  # a song's speed and beat times (from the song listener), for Snap to beat
                return self.send_json(song_beats(q.get("song", [""])[0]))
            if p == "/api/songs":
                import build as B
                import os
                lib = S.MUSIC  # your music folder (settings.json)
                files = []
                for lib in (S.MUSIC, PROJ.songs):  # plus songs kept inside an archived project
                    for d, _, names in os.walk(lib, followlinks=True):
                        for n in names:
                            if pathlib.Path(n).suffix.lower() in (".mp3", ".m4a", ".wav", ".aif", ".aiff") and "preview" not in n.lower():
                                files.append(str((pathlib.Path(d) / n).relative_to(lib)))
                files = sorted(set(files))
                return self.send_json({"library": files, "loops": list(B.SONGS), "feel": song_feel()})
        except (ValueError, SystemExit) as e:
            return self.send_error(400, str(e))
        self.send_error(404)

    def do_POST(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        if u.path == "/api/upload":
            return self.upload(q)
        if u.path == "/api/playlog":  # the preview's playback recorder (finding hitches in the Mac app)
            n = int(self.headers.get("Content-Length") or 0)
            out = pathlib.Path.home() / "Library/Logs/director-mode-playback.json"
            out.write_bytes(self.rfile.read(n))
            return self.send_json({"ok": True})
        if u.path == "/api/storyboard":  # the person changed a storyboard on its page, or OK'd it
            sp = storyboard_project(q)
            name = q.get("name", [""])[0]
            if sp is None or not storyboard.NAME.fullmatch(name) or storyboard.load(sp, name) is None:
                return self.send_error(404)
            data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            with lock:
                saved = storyboard.save(sp, name, data, by="you")
            saved["changes"] = storyboard.changes(saved)
            return self.send_json({"ok": True, "board": saved})
        if u.path == "/api/open-project":  # switch to another project
            folder = q.get("folder", [""])[0]
            match = [x for x in paths.all_projects() if x.name == folder]
            if not match:
                return self.send_error(404)
            if any(r["proc"].poll() is None for r in RENDERS.values()):
                return self.send_json({"ok": False, "error": "A video is still being made. Try again when it's done."}, 409)
            with lock:
                use(match[0])
            if PROJ.status == "archived":
                start_ready()
            return self.send_json({"ok": True, "status": PROJ.status})
        if u.path == "/api/new-project":
            title = q.get("title", [""])[0].strip()
            if not title:
                return self.send_error(400)
            with lock:
                use(paths.new_project(title))
            return self.send_json({"ok": True, "folder": PROJ.name})
        if u.path == "/api/new-video":
            with lock:
                name = paths.new_video(PROJ, q.get("title", ["My new video"])[0] or "My new video")
            return self.send_json({"ok": True, "name": name})
        if u.path == "/api/shape-copy":  # Wide / Tall / Square buttons: open (or make) that shape's copy
            shape, name = q.get("shape", [""])[0], q.get("name", [""])[0]
            if shape not in paths.SHAPE_NAMES or not re.fullmatch(r"[\w-]+", name) or not (EDITS / f"{name}.json").exists():
                return self.send_error(400)
            with lock:
                new, made = paths.shape_copy(PROJ, name, shape)
            return self.send_json({"name": new, "made": made})
        if u.path in ("/api/voice-add", "/api/voice-add-stop"):  # add a voice tool from the panel, or ✕ to stop that
            what = q.get("what", [""])[0]
            if what not in ADDONS:
                return self.send_error(400)
            return self.send_json(addon_start(what) if u.path == "/api/voice-add" else addon_stop(what))
        if u.path == "/api/voice-stop":
            return self.send_json(voice_stop(q.get("src", [""])[0]))
        if u.path == "/api/voice-start":  # the Voice section's buttons: clean, strong, line, split
            kind, src = q.get("kind", [""])[0], q.get("src", [""])[0]
            if kind not in ("light", "strong", "line", "split") or not (MEDIA / src).is_file() or "/" in src:
                return self.send_error(400)
            return self.send_json(voice_start(kind, src, float(q.get("a", ["0"])[0]), float(q.get("b", ["0"])[0])))
        if u.path == "/api/claude-working":  # the Unlock button: a Claude outside Director stopped without saying so
            working.stop(PROJ.work)
            return self.send_json({"ok": True})
        if u.path == "/api/chat-warm":
            name = q.get("name", [""])[0]
            if re.fullmatch(r"[\w-]+", name):
                threading.Thread(target=chat_with_claude, args=(name, "", "", True), daemon=True).start()
            return self.send_json({"ok": True})
        if u.path == "/api/link-info":  # an example video's title, so Claude and the steps can name it
            return self.send_json(link_info(q.get("url", [""])[0]))
        if u.path == "/api/settings":  # Settings (the gear): save
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            S.save({k: body[k] for k in ("your_name", "music_folder", "copy_to_downloads", "my_style") if k in body})
            return self.send_json({"ok": True})
        if u.path == "/api/pick-folder":  # Choose folder, in a web browser: the Mac's own folder picker
            r = subprocess.run(["osascript", "-e", 'POSIX path of (choose folder with prompt "Choose the folder with your photos and videos")'],
                               capture_output=True, text=True)
            return self.send_json({"path": r.stdout.strip().rstrip("/") if r.returncode == 0 else ""})
        if u.path == "/api/show-project":  # open the project's folder in Finder
            subprocess.run(["open", str(PROJ.root)])
            return self.send_json({"ok": True})
        if u.path == "/api/free-space":  # "Free up space": clear render leftovers in every project
            busy = {k[0] for k, r in RENDERS.items() if r["proc"].poll() is None}
            busy |= {k for k, r in GETTING_READY.items() if r.get("state") == "running"}
            busy |= {k[0] for k, r in SMALLER.items() if r.get("state") == "running"}
            freed = space.free(skip=busy)
            measure()
            return self.send_json({"ok": True, "freed": freed, "skipped": len(busy)})
        if u.path == "/api/archive":  # "Done with this project"
            if any(r["proc"].poll() is None for r in RENDERS.values()):
                return self.send_json({"ok": False, "error": "A video is still being made. Try again when it's done."}, 409)
            with lock:
                try:
                    res = archive.archive(PROJ)
                except SystemExit as e:
                    return self.send_json({"ok": False, "error": str(e)}, 400)
            return self.send_json(res)
        if u.path == "/api/state":  # what you have selected and where the red line is, so Claude anywhere can see it
            name = q.get("name", ["video1"])[0]
            if not re.fullmatch(r"[\w-]+", name):
                return self.send_error(400)
            data = json.loads(self.rfile.read(int(self.headers["Content-Length"])) or b"{}")
            data["updated"] = datetime.datetime.now().isoformat(timespec="seconds")
            WORK.mkdir(parents=True, exist_ok=True)
            tmp = WORK / f".state_{name}.tmp"
            tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1))
            tmp.replace(WORK / f"state_{name}.json")
            return self.send_json({"ok": True})
        if u.path == "/api/transcribe":  # you talk to Claude: speech to words, all on this Mac
            data = self.rfile.read(int(self.headers["Content-Length"]))
            return self.send_json(transcribe(data) if data else {"text": "", "words": []})
        name = q.get("name", ["video1"])[0]
        if u.path in ("/api/render", "/api/open", "/api/chat", "/api/smaller", "/api/render-stop", "/api/chat-stop") and not re.fullmatch(r"[\w-]+", name):
            return self.send_error(400)
        if u.path == "/api/render-stop":
            return self.send_json(stop_render(name))
        if u.path == "/api/chat-stop":
            return self.send_json(stop_chat(name))
        if u.path == "/api/render":
            return self.send_json(start_render(name, q.get("size", ["full"])[0]))
        if u.path == "/api/open":  # show the finished video in QuickTime (or in Finder, with show=1)
            out = PROJ.finished_file(name)
            which = {"small": " (small)", "text": " (for texting)"}.get(q.get("which", [""])[0])
            if out and which:
                out = out.with_name(out.stem + which + ".mp4")
            ok = bool(out and out.exists())
            if ok:
                subprocess.run(["open", "-R", str(out)] if q.get("show") else ["open", str(out)])
            return self.send_json({"ok": ok, "file": out.name if ok else "", "mb": round(out.stat().st_size / 1e6, 1) if ok else 0})
        if u.path == "/api/smaller":  # make a smaller copy: size=small or size=text
            size = q.get("size", ["small"])[0]
            st = SMALLER.get((str(PROJ.root), name), {})
            if size in ("small", "text") and st.get("state") != "running":
                SMALLER[(str(PROJ.root), name)] = {"state": "running", "size": size}
                threading.Thread(target=make_smaller, args=(name, size), daemon=True).start()
            return self.send_json(SMALLER.get((str(PROJ.root), name), {}))
        if u.path == "/api/chat":
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])) or b"{}")
            return self.send_json(chat_with_claude(name, body.get("message", ""), body.get("context", "")))
        if u.path != "/api/project":
            return self.send_error(404)
        name = q.get("name", ["video1"])[0]
        if not re.fullmatch(r"[\w-]+", name):
            return self.send_error(400)
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        f = EDITS / f"{name}.json"
        base = q.get("base", [""])[0]
        with lock:
            # Refuse to save over a newer file (e.g. Claude changed it, or another tab saved first).
            if f.exists() and base != str(f.stat().st_mtime_ns):
                return self.send_json({"ok": False, "stale": True}, 409)
            text = json.dumps(data, ensure_ascii=False, indent=1)
            f.write_text(text)
        if q.get("keep", ["0"])[0] == "1":  # a "Save" click also keeps a dated copy
            hist = KEEP / "history"
            hist.mkdir(exist_ok=True)
            stamp = datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S")
            (hist / f"{name}_{stamp}.json").write_text(text)
        self.send_json({"ok": True, "version": str(f.stat().st_mtime_ns)})


def upload_into_media(self, q):
    """You drop your own video or photo into the editor: it's added to media/
    (originals are never changed), then the library is brought up to date."""
    name = pathlib.Path(unquote(q.get("name", [""])[0])).name
    ext = pathlib.Path(name).suffix.lower()
    song = ext in (".mp3", ".m4a", ".wav", ".aif", ".aiff")
    if not name or not song and ext not in (".mov", ".mp4", ".m4v", ".heic", ".jpg", ".jpeg", ".png"):
        return self.send_json({"ok": False, "error": "Only videos (.mov .mp4), photos (.heic .jpg .png) and songs (.mp3 .m4a .wav) can be added."}, 400)
    home = S.MUSIC if song else MEDIA  # songs go in your music folder, so every project can use them
    dest = home / name
    n = 1
    while dest.exists():
        dest = home / f"{pathlib.Path(name).stem} (added {n}){pathlib.Path(name).suffix}"
        n += 1
    left = int(self.headers["Content-Length"])
    with open(dest, "wb") as f:
        while left > 0:
            chunk = self.rfile.read(min(1 << 20, left))
            if not chunk:
                break
            f.write(chunk)
            left -= len(chunk)
    if song:
        return self.send_json({"ok": True, "name": dest.name, "song": True})
    added = KEEP / "added.json"  # list of what you added yourself
    lst = json.loads(added.read_text()) if added.exists() else []
    lst.append({"name": dest.name, "when": datetime.datetime.now().isoformat(timespec="seconds")})
    added.write_text(json.dumps(lst, indent=1))
    with lock:  # make its preview and thumbnail, and add it to the library
        subprocess.run([sys.executable, str(EDITOR / "prepare.py")], cwd=ROOT,
                       env={**os.environ, "AVE_PROJECT": str(PROJ.root)}, capture_output=True)
    return self.send_json({"ok": True, "name": dest.name})


H.upload = upload_into_media

def transcribe(data):
    ff = tools.ffmpeg()
    wc = tools.whisper()
    model = tools.whisper_model()
    with tempfile.TemporaryDirectory() as d:
        src, wav = pathlib.Path(d) / "talk.webm", pathlib.Path(d) / "talk.wav"
        src.write_bytes(data)
        subprocess.run([ff, "-v", "error", "-y", "-i", str(src), "-ar", "16000", "-ac", "1", str(wav)], capture_output=True)
        if not wav.exists():
            return {"text": "", "words": []}
        # one piece per word, with when it was said, so clicks made while talking land next to the right word
        out = pathlib.Path(d) / "talk"
        subprocess.run([wc, "-m", str(model), "-f", str(wav), "-ml", "1", "-sow", "-oj", "-of", str(out), "-np"], capture_output=True, text=True)
        try:
            pieces = json.loads((out.with_suffix(".json")).read_text(errors="replace")).get("transcription", [])
        except (OSError, ValueError):
            pieces = []
        words, depth = [], 0
        for p in pieces:
            w = p.get("text", "").strip()
            if not w:
                continue
            # whisper writes sounds as (beep), [music], (wind howling): those aren't words, so drop them
            opens, closes = sum(w.count(c) for c in "([*"), sum(w.count(c) for c in ")]*")
            skip = depth > 0 or opens > 0
            depth = max(0, depth + opens - closes) if "*" not in w else (0 if depth else 1)
            if skip or w.lower().strip(" .") in ("blank_audio", "silence"):
                continue
            words.append({"w": w, "s": p.get("offsets", {}).get("from", 0)})
        return {"text": " ".join(x["w"] for x in words), "words": words}


# ---------- "Auto fix" color ----------
def auto_color(src, a, b):
    """Look at a few small frames and suggest Brightness, Contrast, Warmth and Color (each -1 to 1).
    Gentle on purpose: it should fix a dim or gray clip, not change the mood of a sunset."""
    ff = tools.ffmpeg()
    name = pathlib.Path(src).name
    frames = []
    if pathlib.Path(name).suffix.lower() in (".heic", ".jpg", ".jpeg", ".png"):
        jobs = [["-i", str(photo_med(name))]]
    else:
        vid = safe(WORK / "preview", pathlib.Path(name).stem + ".mp4")
        b = b if b > a else a + 1
        jobs = [["-ss", f"{a + (b - a) * f:.2f}", "-i", str(vid)] for f in (0.2, 0.5, 0.8)]
    for j in jobs:
        r = subprocess.run([ff, "-v", "error", *j, "-frames:v", "1", "-vf", "scale=64:36,format=rgb24", "-f", "rawvideo", "-"],
                           capture_output=True)
        if len(r.stdout) == 64 * 36 * 3:
            frames.append(r.stdout)
    if not frames:
        return {"ok": False}
    ys, R, G, Bl, sat = [], 0, 0, 0, 0
    for raw in frames:
        for i in range(0, len(raw), 3):
            r_, g_, b_ = raw[i], raw[i + 1], raw[i + 2]
            ys.append(0.299 * r_ + 0.587 * g_ + 0.114 * b_)
            R += r_; G += g_; Bl += b_; sat += max(r_, g_, b_) - min(r_, g_, b_)
    n = len(ys); ys.sort()
    mean, lo, hi = sum(ys) / n, ys[int(n * 0.02)], ys[int(n * 0.98)]
    cl = lambda v, x, y: round(max(x, min(y, v)), 2)
    bright = cl((118 - mean) / 30.6 * 0.6, -0.5, 0.6) if abs(118 - mean) > 15 else 0
    rng = max(1, hi - lo)
    contrast = cl((200 / rng - 1) / 0.35 * 0.4, 0, 0.4) if rng < 170 else 0
    warm = cl((Bl - R) / n / 255 * 3, -0.15, 0.4)  # warm lamplight is usually the mood; only fix strong blue
    warm = warm if abs(warm) >= 0.05 else 0
    color = 0.25 if sat / n / 255 < 0.12 else 0
    return {"ok": True, "color": {"b": bright, "c": contrast, "w": warm, "s": color}}


# ---------- "Make the video" button ----------
RENDERS = {}
SMALLER = {}  # smaller copies being made: (project, video) -> status


def make_smaller(name, size):
    """A smaller copy of the finished video: "small" to email or share, "text" to send in a text.
    Small: 720 on the short side, good quality. For texting: 480 on the short side, aiming for about 15 MB."""
    key = (str(PROJ.root), name)
    full = PROJ.finished_file(name)
    if not (full and full.exists()):
        SMALLER[key] = {"state": "failed", "size": size, "detail": "Make the video first."}
        return
    SMALLER[key] = {"state": "running", "size": size}
    side = 720 if size == "small" else 480
    out = full.with_name(f"{full.stem} ({'small' if size == 'small' else 'for texting'}).mp4")
    scale = f"scale='if(gt(iw,ih),-2,{side})':'if(gt(iw,ih),{side},-2)'"
    if size == "small":
        rate = ["-crf", "24", "-preset", "medium", "-b:a", "128k"]
    else:
        try:
            dur = float(subprocess.run([tools.find("ffprobe") or "ffprobe", "-v", "error", "-show_entries", "format=duration",
                                        "-of", "csv=p=0", str(full)], capture_output=True, text=True).stdout.strip())
        except ValueError:
            dur = 60.0
        kbps = int(max(250, min(1500, 15 * 8 * 1000 / max(dur, 1) - 96)))  # 15 MB spread over the whole video
        rate = ["-b:v", f"{kbps}k", "-maxrate", f"{int(kbps * 1.4)}k", "-bufsize", f"{kbps * 2}k", "-preset", "medium", "-b:a", "96k"]
    tmp = out.with_name(out.stem + ".part.mp4")
    pr = PROCS[("smaller",) + key] = start_job([str(tools.ffmpeg()), "-v", "error", "-y", "-i", str(full), "-vf", scale, "-c:v", "libx264",
                                               "-pix_fmt", "yuv420p", *rate, "-c:a", "aac", "-movflags", "+faststart", str(tmp)],
                                              stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    r = subprocess.CompletedProcess(pr.args, None, "", pr.communicate()[1])
    r.returncode = pr.returncode
    PROCS.pop(("smaller",) + key, None)
    if SMALLER.get(key, {}).get("state") == "stopped":
        tmp.unlink(missing_ok=True)
        return
    if r.returncode != 0:
        tmp.unlink(missing_ok=True)
        SMALLER[key] = {"state": "failed", "size": size, "detail": r.stderr.strip()[-400:]}
        return
    stamp = f"{datetime.date.today().isoformat()} {datetime.datetime.now():%H%M%S}"
    if out.exists():  # the last one goes to the Trash, in case it was wanted
        shutil.move(str(out), str(pathlib.Path.home() / ".Trash" / f"{out.stem} (old, replaced {stamp}).mp4"))
    tmp.rename(out)
    if S.S.get("copy_to_downloads", True):  # like the full video, a copy lands in Downloads too
        dl = pathlib.Path.home() / "Downloads" / out.name
        dl.parent.mkdir(exist_ok=True)
        if dl.exists():
            shutil.move(str(dl), str(pathlib.Path.home() / ".Trash" / f"{dl.stem} (old, replaced {stamp}).mp4"))
        shutil.copy2(out, dl)
    SMALLER[key] = {"state": "done", "size": size, "file": out.name, "mb": round(out.stat().st_size / 1e6, 1)}


def start_render(name, size="full"):
    """Make the video. The full-size one always goes in Finished (it's the master copy). The size picked
    first ("full", "small" or "text") is the one that lands in Downloads; a smaller one is made right after."""
    key = (str(PROJ.root), name)  # the same video name can be in two projects
    r = RENDERS.get(key)
    if r and r["proc"].poll() is None:
        return render_status(name)
    size = size if size in ("small", "text") else "full"
    SMALLER.pop(key, None)
    log = WORK / f"render_{name}.log"
    py = tools.render_python()
    env = {**os.environ, "AVE_PROJECT": str(PROJ.root), **({"AVE_NO_DOWNLOAD": "1"} if size != "full" else {})}
    proc = start_job([str(py), str(ROOT / "edits" / "render.py"), name], cwd=ROOT, env=env,
                     stdout=open(log, "w"), stderr=subprocess.STDOUT)
    RENDERS[key] = {"proc": proc, "log": log, "started": datetime.datetime.now(), "size": size, "last": PROJ.finished_file(name)}
    return render_status(name)


def stop_render(name):
    """The ✕ next to Making…: stop making the video. The last finished video stays (or comes back) as it was."""
    key = (str(PROJ.root), name)
    r = RENDERS.get(key)
    stopped = False
    if r and stop_tree(r["proc"]):
        stopped = r["stopped"] = True
        t0 = r["started"].timestamp()
        for f in PROJ.out.glob("*.mp4") if PROJ.out.exists() else []:  # a half-written video from this run
            if f.stat().st_mtime >= t0:
                to_trash(f, "unfinished")
        last = r.get("last")
        if last and not last.exists():  # it was already moved to the Trash to make room: bring it back
            try:
                old = sorted((f for f in (pathlib.Path.home() / ".Trash").glob(glob_escape(last.stem) + " (old, replaced *).mp4")
                              if f.stat().st_mtime >= t0 - 5 or f.stat().st_ctime >= t0 - 5), key=lambda f: f.stat().st_ctime)
            except OSError:  # macOS can keep programs out of the Trash; then it stays there for you to put back
                old = []
            if old:
                shutil.move(str(old[-1]), str(last))
    st = SMALLER.get(key, {})
    if st.get("state") == "running":
        st["state"] = "stopped"
        stopped = stop_tree(PROCS.pop(("smaller",) + key, None)) or stopped
        if r:
            r["stopped"] = True
    return {"ok": stopped}


def render_status(name):
    r = RENDERS.get((str(PROJ.root), name))
    if not r:
        return {"state": "idle"}
    lines = [l for l in r["log"].read_text(errors="ignore").splitlines() if l.strip()] if r["log"].exists() else []
    m = [re.match(r"\s*(\d+)/(\d+)", l) for l in lines]
    m = [x for x in m if x]
    pct = int(int(m[-1].group(1)) / int(m[-1].group(2)) * 90) if m else 0
    code = r["proc"].poll()
    if r.get("stopped"):
        return {"state": "stopped"}
    if code is None:
        return {"state": "running", "pct": pct, "secs": (datetime.datetime.now() - r["started"]).seconds}
    done = any(l.startswith("DONE") for l in lines)
    size = r.get("size", "full")
    if not (done and code == 0):
        return {"state": "failed", "pct": 100, "size": size, "detail": "\n".join(lines[-4:])[-600:]}
    if size != "full":  # now make the size they picked from the full one
        key = (str(PROJ.root), name)
        if not r.get("chained"):
            r["chained"] = True
            SMALLER[key] = {"state": "running", "size": size}
            threading.Thread(target=make_smaller, args=(name, size), daemon=True).start()
        st = SMALLER.get(key, {})
        if st.get("state") == "running":
            return {"state": "running", "pct": 95, "size": size, "secs": (datetime.datetime.now() - r["started"]).seconds}
        if st.get("state") == "failed":
            return {"state": "failed", "pct": 100, "size": size, "detail": st.get("detail", "")}
        return {"state": "done", "pct": 100, "size": size, "file": st.get("file"), "mb": st.get("mb")}
    full = PROJ.finished_file(name)
    mb = round(full.stat().st_size / 1e6, 1) if full and full.exists() else None
    return {"state": "done", "pct": 100, "size": size, "file": full.name if full else "", "mb": mb}


# ---------- chat with Claude inside the editor ----------
CLAUDE = tools.claude()
SYSTEM = """You are Claude, co-editing a video with {who} inside Director (a page on their computer). They edit by hand, you edit by changing the project file, and you both see the same edit.
Don't assume they know code. Answer in a few short, plain sentences with everyday words.
The project folder is {proj} (your working folder). The editor app's code and notes are in {app}.
The edit lives in Videos/{name}.json (the full format is in {app}/GUIDE.md: "items" are the clips and photos on the main row in
order, with in/out or dur, motion boxes, "moves" (2.0 movements on the whole picture), fades, transitions, volume, music, live; "pieces" are the words and pictures on top, each
on a row (words, words2..., over, over2...) and riding on the item it starts on: "at" = that item's id, "off" = seconds into it,
"len"; words have "what" (caption, banner, title, next or an animated style) and "set" {a, b, c}; 2.0 words, marks and shapes
(bigword, quote, typewriter, arrow, circle, badge, countdown and more, see GUIDE.md "Words, marks and shapes") have "set" with
their own settings, "pos" {x, y, size} and "moves"; captions, name bars and looks (snow, grain, light leak, vignette, confetti) are
kinds too; sound effects are pieces with "what": "sound" on the sfx rows, see GUIDE.md). To change the edit, edit that
file directly: keep it valid JSON, keep existing ids, give new items and pieces a new unique id, times are seconds.
The editor shows your changes the moment the file changes, and they can press Undo.
📍 tags in their message mark spots they clicked on the timeline while talking or typing, right where they said "here" or "this one". Each tag says which piece (clip 4 = the 4th piece on the main row) and the time in the video; the part in [brackets] gives the item id and file. Trust the tags over your own guess.
.helper/state_{name}.json says what they have selected and where the red line is ("this clip", "here"), plus their recent changes, and which screen they're on ("screen": Simple mode has an icon strip on the left with Videos, Photos, Music, Words and Effects and a short timeline of just the shots; the full editor has the shelf and every row). Say where to click on the screen they see. Helpful files: .project/transcripts/<video>.srt (what people
say), .helper/library.json (every video and photo with dates and first words), .helper/live.json (photos that have Live clips).
To look at a moment, you may grab one frame with ffmpeg from Originals/<file> into .helper/ and Read it.
To look through lots of photos and videos at once (to pick the best ones), run exactly this, on its own (no cd, no pipes,
nothing before or after it, or the Mac blocks it): python3 "{app}/edits/look.py" all  (or photos, or videos; add --start 121
for the next ones, --count 60 for fewer). It makes numbered picture sheets in date order, 30 per sheet, and lists which file
is which. Read the sheets. Don't write your own scripts for this: they get blocked. Other commands, pipes and scripts you
write are blocked too, so stick to Read, Glob, Grep, ffmpeg, ffprobe, and the editor's own commands.
To hear songs (you can't hear audio yourself), run exactly this, on its own: python3 "{app}/edits/listen.py" list
(one line per song: feel, instruments, speed, big moment, ending), or python3 "{app}/edits/listen.py" "<song>" for full notes
on one song (its flow over time, big moment and ending). Pick and place music from these notes, not from file names.
To add captions that follow the voice, run exactly this, on its own: python3 "{app}/edits/words.py" captions {name} <item id or all> [style]
(styles: capbox, capkaraoke, capsteady, capbouncy, cappop, caphl, cappill, capemoji). It times every word to the voice.
The storyboard step in GUIDE.md ("Storyboard first") isn't used in this box yet: here, when they say start, build the first draft
right away. Only if they ask for a storyboard or a shot list, make one the GUIDE.md way. Its commands, each run exactly like this,
on its own: python3 "{app}/edits/storyboard.py" check {name} (after you write the file; it prints the link to give them),
python3 "{app}/edits/storyboard.py" status {name} (is it OK'd, and what did they change).
To put the cuts on the beat of the music, run exactly this, on its own: python3 "{app}/edits/beats.py" {name} --snap
(leave out --snap to only look; --every 2 uses the strong beats). It leaves clips with talking whole.
Music is real recorded, free-to-use songs only, never made in code; GUIDE.md, "Music rules", says how to check a song's terms.
Maps (maproute, mapflight, mappin) need only place names in from and to; the editor finds the spots. To check one, run exactly
this, on its own: python3 "{app}/edits/places.py" "<place>"
Never change or delete files in Originals/. Don't make the finished video (they have a Make the video button).
Read the video's "brief" in its file before every change; add lasting requests to it.
How to start a new video (interview, bring in a folder of photos and videos with edits/start.py, build the first draft) and the full
file format are in {app}/GUIDE.md: read it when starting a video or when unsure.
End by saying what you changed, or that you changed nothing."""


def song_feel():
    """A few words per song from the song listener (edits/listen.py), for the Music tab: "calm, dreamy · piano"."""
    try:
        import listen
        notes, base = listen.load_notes(), listen.baseline()
        return {name: listen.short(n, base) for name, n in notes.items() if "feel" in n}
    except Exception:  # noqa: BLE001  (no notes yet, or a half-written file: just show no descriptions)
        return {}


def storyboard_project(q):
    """The project a storyboard link is about: the one named in "folder", or the one that's open. Opening a
    storyboard never switches the project that's open in the editor."""
    folder = q.get("folder", [""])[0]
    if not folder:
        return PROJ
    return next((x for x in paths.all_projects() if x.name == folder), None)


def song_beats(name):
    """Beat times of one song from the song listener's notes ({} if it hasn't listened to that song yet)."""
    try:
        import listen
        n = listen.load_notes().get(name) or {}
        return {"tempo": n.get("tempo"), "beats": n.get("beats") or []}
    except Exception:  # noqa: BLE001
        return {}


def link_info(url):
    """Title and channel of a video link (YouTube and Vimeo through their public oEmbed; other pages: the <title>)."""
    import urllib.request, urllib.parse, html as H
    if not re.match(r"https?://", url or ""):
        return {"title": "", "author": ""}
    host = urlparse(url).netloc.lower()
    try:
        if any(h in host for h in ("youtube.com", "youtu.be", "vimeo.com")):
            api = ("https://vimeo.com/api/oembed.json?url=" if "vimeo" in host else "https://www.youtube.com/oembed?format=json&url=")
            with urllib.request.urlopen(api + urllib.parse.quote(url, safe=""), timeout=6) as r:
                d = json.loads(r.read())
            return {"title": d.get("title", ""), "author": d.get("author_name", "")}
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=6) as r:
            page = r.read(300000).decode("utf-8", "ignore")
        m = re.search(r"<title[^>]*>(.*?)</title>", page, re.S | re.I)
        return {"title": H.unescape(m.group(1)).strip()[:150] if m else "", "author": ""}
    except Exception:
        return {"title": "", "author": ""}


def style_note():
    """My style: their taste for every video, from Settings."""
    st = S.my_style()
    head = ("\nMy style (their taste for every video, in every project; follow it unless the brief or they say otherwise):\n" + st + "\n"
            if st else "\nMy style (their taste for every video) is empty so far.\n")
    return head + ("When they say something that should hold for every video, not just this one (\"I always...\", \"never use...\", "
                   "\"I like my titles...\"), add it as one short line to {app}/my-style.txt and tell them \"I added that to My style.\" "
                   "Things just for this video go in its brief instead.\n")


# While a video is still empty, Claude is interviewing (voice first, one question at a time, and quick).
# Reading files is what makes a reply take 6 to 10 seconds; a plain reply takes about 3, so the interview just talks.
INTERVIEW = """
This video is still empty, so right now you're interviewing them before the first draft. They're probably talking out loud.
- Don't read files or run anything while you interview. Just reply, fast, in one to three short sentences.
- Ask one question at a time. Start from their vision, then follow what they say: if it's a trip, ask where they went and
  which moments mattered most; if it's for someone, ask about that person. Be warm and curious, like a friend who edits videos.
- Over the talk, learn: what it's for, who will watch, about how long, the feel (and music they love or hate), and moments or
  people that must be in it.
- Example videos help more than anything else, so ask for one on purpose, right after you understand their vision: "Do you
  have a video or two with the feel you want? Paste the link in step 2, under Show Claude a video you love." Ask once; if
  they say no, that's fine.
- When they share one ("Here's a video with the feel I want: ..."), you get its title. Don't open the link. Say in a few
  words what you take from the title, then ask what they love about it: the pace, the music, how it starts, the words on
  screen? What they say about it is gold for the brief.
- You also need the folder with their photos and videos. They can click Choose folder in step 3, or just say where it is.
- When you have the basics and the folder, ask if they're ready: "Anything else you want me to know, or shall I start?"
  and put [start] on its own line at the very end. The editor turns that into a Start button, so they never have to guess
  when to say go. Do this right away when they choose the folder after you've talked, and in every reply after that.
  If you still need the folder, ask for it instead (no [start] yet).
- "I'm ready. Please start the first draft." (the Start button), or "go", "start", "that's all": read {app}/GUIDE.md, write
  what you learned into the video's brief, bring the folder in, and build the first draft. If you
  never got the folder, ask for it first. Your reply when it's done: say what you made, short.
- To bring the folder in, run exactly this, on its own (no cd, nothing before or after it, or the Mac blocks it):
  python3 "{app}/edits/start.py" "<their folder>" --project "{projfolder}"
  A big folder takes a while, so run it in the background. It copies first, then gets things ready; you can start
  looking with the picture sheets as soon as it says "Copied into". Don't ask them to approve anything.
- While you interview, don't say whether you changed anything."""


# Keep Claude running between messages (2026-12-04). Starting Claude takes about 4 seconds on every message;
# a Claude that stays open answers in about 2. One stays open per video (and per mode: interview or editing),
# and closes itself after 20 quiet minutes. If anything goes wrong, the message is sent the old way.
class LiveClaude:
    def __init__(self, key, cmd, cwd, env):
        import queue
        self.key, self.used, self.q = key, datetime.datetime.now(), queue.Queue()
        self.stopped = False
        self.proc = subprocess.Popen(cmd + ["--input-format", "stream-json", "--output-format", "stream-json", "--verbose"],
                                     cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.DEVNULL, text=True)
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        for line in self.proc.stdout:
            try:
                d = json.loads(line)
            except ValueError:
                continue
            if d.get("type") == "result":
                self.q.put(d)
        self.q.put(None)  # it closed

    def alive(self):
        return self.proc.poll() is None

    def ask(self, prompt, timeout=900):
        import queue
        self.used = datetime.datetime.now()
        self.proc.stdin.write(json.dumps({"type": "user", "message": {"role": "user", "content": prompt}}) + "\n")
        self.proc.stdin.flush()
        try:
            return self.q.get(timeout=timeout)
        except queue.Empty:
            self.close()
            return None

    def close(self):
        try:
            self.proc.kill()
        except Exception:
            pass

    def stop(self):  # the ✕ on "Claude is working": end this answer now (what it already changed stays, and Undo takes it back)
        self.stopped = True
        for child in subprocess.run(["pgrep", "-P", str(self.proc.pid)], capture_output=True, text=True).stdout.split():
            subprocess.run(["pkill", "-TERM", "-P", child], capture_output=True)  # what it was running (ffmpeg and such)
            subprocess.run(["kill", "-TERM", child], capture_output=True)
        self.close()


LIVE_CLAUDE = {}
LIVE_LOCK = threading.Lock()


# Every long job can be stopped with its ✕ (the owner's rule, 2026-12-21: "so they don't feel stuck").
# Each job runs in its own process group, so stopping it also stops what it started (ffmpeg, avconvert).
PROCS = {}  # (job kind, project folder, name) -> the running process


def start_job(cmd, **kw):
    return subprocess.Popen(cmd, start_new_session=True, **kw)


def stop_tree(proc):
    import signal
    if not proc or proc.poll() is not None:
        return False
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(proc.pid, sig)
        except (ProcessLookupError, PermissionError):
            pass
        try:
            proc.wait(timeout=3)
            break
        except subprocess.TimeoutExpired:
            continue
    return True


def to_trash(f, why="stopped"):
    f = pathlib.Path(f)
    if f.exists():
        shutil.move(str(f), str(pathlib.Path.home() / ".Trash" / f"{f.stem} ({why} {datetime.datetime.now():%Y-%m-%d %H%M%S}){f.suffix}"))


VOICE_JOBS = {}  # (project folder, src) -> {"kind", "state": running|done|failed, "started", "est", "note", "made"}


def voice_ready():
    """Which optional sound tools are set up (a quick look for their files, not a full start-up)."""
    cp, vp = tools.clean_python(), tools.voice_python()
    model = pathlib.Path(cp).parent.parent / "model" / "enhancer_stage2" / "ds" / "G" / "default" / "mp_rank_00_model_states.pt" if cp else None
    split = bool(vp) and any((pathlib.Path(vp).parent.parent / "lib").glob("python*/site-packages/demucs"))
    if os.environ.get("AVE_PRETEND_NO_VOICE"):  # tests: see the panel the way a Mac without them sees it
        return {"clean": False, "split": False}
    return {"clean": bool(cp and model.exists()), "split": split}


# Adding a voice tool from the panel (2026-12-21): the switch is grayed out with an "Add it" offer until it's set up.
ADDONS = {"clean": {"cmd": "clean", "dir": "clean", "gb": 1.7, "mins": "5 to 15"},
          "split": {"cmd": "voice", "dir": "voice", "gb": 1.5, "mins": "5 to 15"}}
ADD_JOBS = {}  # "clean" or "split" -> {"state": running|done|failed|stopped, "started", "note"}


def addon_start(what):
    a = ADDONS[what]
    if ADD_JOBS.get(what, {}).get("state") == "running":
        return {"ok": True}
    folder = tools.TOOLS / a["dir"]
    job = ADD_JOBS[what] = {"state": "running", "started": time.time(), "note": "", "new": not folder.exists()}

    def run():
        pr = PROCS[("add", what)] = start_job([sys.executable, str(ROOT / "setup.py"), a["cmd"]], cwd=ROOT,
                                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        out = pr.communicate()[0]
        PROCS.pop(("add", what), None)
        if job["state"] == "stopped":
            return
        if pr.returncode == 0 and voice_ready()[what]:
            job.update(state="done")
        else:
            job.update(state="failed", note=[l for l in out.splitlines() if l.strip()][-1][:300] if out.strip() else "")
            if job["new"]:
                shutil.rmtree(folder, ignore_errors=True)  # a half-made one would look ready when it isn't
    threading.Thread(target=run, daemon=True).start()
    return {"ok": True}


def addon_stop(what):
    job = ADD_JOBS.get(what)
    if not job or job["state"] != "running":
        return {"ok": False}
    job["state"] = "stopped"
    stop_tree(PROCS.pop(("add", what), None))
    if job["new"]:  # throw away what it had downloaded so far
        shutil.rmtree(tools.TOOLS / ADDONS[what]["dir"], ignore_errors=True)
    return {"ok": True}


def voice_info(src):
    sys.path.insert(0, str(ROOT / "edits"))
    import clean
    base = clean.base_name(src)
    stem, ext = pathlib.Path(base).stem, pathlib.Path(base).suffix
    have = {f.name for f in MEDIA.glob(glob_escape(stem) + "*") if f.is_file() and not f.name.endswith(".part" + f.suffix)}
    out = {"base": base, "light": stem + " (clean voice)" + ext, "strong": stem + " (clean voice strong)" + ext,
           "split": stem + " (voice only)" + ext, **{"can_" + k: v for k, v in voice_ready().items()}}
    out["have"] = [k for k in ("light", "strong", "split") if out[k] in have]
    out["add"] = {k: {**ADDONS[k], **({"job": {**ADD_JOBS[k], "elapsed": time.time() - ADD_JOBS[k]["started"]}} if k in ADD_JOBS else {})} for k in ADDONS}
    job = VOICE_JOBS.get((str(PROJ.root), base))
    if job:
        out["job"] = {**job, "elapsed": time.time() - job["started"]}
    return out


def glob_escape(s):
    import glob
    return glob.escape(s)


def voice_start(kind, src, a=0.0, b=0.0):
    """Run a clean-up or split in the background; the Voice section asks /api/voice how it's going."""
    sys.path.insert(0, str(ROOT / "edits"))
    import clean
    base = clean.base_name(src)
    key = (str(PROJ.root), base)
    if VOICE_JOBS.get(key, {}).get("state") == "running":
        return {"ok": False, "note": "Already working on this recording."}
    ready = voice_ready()
    if not ready["split" if kind == "split" else "clean"]:
        return {"ok": False, "note": "not set up"}
    try:  # how long the recording is, from the library list, to guess how long this takes
        dur = next(float(v.get("dur") or 60) for v in json.loads((WORK / "library.json").read_text())["videos"] if v["name"] == base)
    except Exception:
        dur = 60.0
    if kind == "line":
        py, cmd, est = tools.clean_python(), ["line", src, str(a), str(b)], 20 + (b - a) * 3
    elif kind == "split":
        py, cmd, est = sys.executable, [base], dur * 0.5 + 20
    else:
        py, cmd, est = sys.executable, [base] + (["strong"] if kind == "strong" else []), dur * 1.1 + 30
    script = ROOT / "edits" / ("voice.py" if kind == "split" else "clean.py")
    job = VOICE_JOBS[key] = {"kind": kind, "state": "running", "started": time.time(), "est": est, "note": "", "made": "", "src": src}
    root = PROJ.root

    pk = ("voice",) + key

    def run():
        env = {**os.environ, "AVE_PROJECT": str(root)}
        pr = PROCS[pk] = start_job([py, str(script), *cmd], cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        out = pr.communicate()[0]
        if job.get("stopped"):
            return
        done = [l[5:].strip() for l in out.splitlines() if l.startswith("DONE ")]
        if pr.returncode or not done:
            job.update(state="failed", note=out.strip()[-300:])
            return
        made = pathlib.Path(done[-1]).name
        job["file"] = made
        with lock:  # its preview copy, so the editor can play it
            if job.get("stopped"):
                return
            PROCS[pk] = start_job([sys.executable, str(EDITOR / "prepare.py")], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            PROCS[pk].wait()
        if not job.get("stopped"):
            job.update(state="done", made=made)
    threading.Thread(target=run, daemon=True).start()
    return {"ok": True}


def voice_stop(src):
    """The ✕ on a running clean-up: stop it and throw away its half-made copy. The clips never changed."""
    sys.path.insert(0, str(ROOT / "edits"))
    import clean
    base = clean.base_name(src)
    key = (str(PROJ.root), base)
    job = VOICE_JOBS.get(key)
    if not job or job.get("state") != "running":
        return {"ok": False}
    job["stopped"] = True
    stop_tree(PROCS.pop(("voice",) + key, None))
    stem = pathlib.Path(base).stem
    for f in MEDIA.glob(glob_escape(stem) + "*"):  # a half-written copy
        if ".part" in f.name:
            f.unlink(missing_ok=True)
    if job.get("file"):  # finished but not used yet: it goes to the Trash, so nothing is left behind
        to_trash(MEDIA / job["file"])
        prev = WORK / "preview"
        for f in prev.glob(glob_escape(pathlib.Path(job["file"]).stem) + "*") if prev.exists() else []:
            to_trash(f) if f.suffix == ".mp4" and ".tmp" not in f.name else f.unlink(missing_ok=True)
    job.update(state="stopped")
    return {"ok": True}


def code_stamp():
    """When the editor's own page code last changed, so an open window can pick up new code by itself."""
    here = pathlib.Path(__file__).resolve().parent
    return str(max(f.stat().st_mtime_ns for f in [here / "index.html", *here.glob("*.js"), *here.glob("*.css")]))


def close_quiet_claudes():
    while True:
        threading.Event().wait(60)
        with LIVE_LOCK:
            for k, c in list(LIVE_CLAUDE.items()):
                if not c.alive() or (datetime.datetime.now() - c.used).seconds > 1200:
                    c.close(); LIVE_CLAUDE.pop(k, None)


threading.Thread(target=close_quiet_claudes, daemon=True).start()


def stop_chat(name):
    with LIVE_LOCK:
        live = [lc for k, lc in LIVE_CLAUDE.items() if k[:2] == (str(PROJ.root), name)]
    for lc in live:
        lc.stop()
    return {"ok": bool(live)}


def chat_with_claude(name, message, context, warm_only=False):
    f = KEEP / f"chat_{name}.json"
    st = json.loads(f.read_text()) if f.exists() else {"log": []}
    prompt = f"{S.NAME or 'They'} said: {message}\n\n(What they have open in the editor: video {name}. {context})"
    try:
        empty = not json.loads((EDITS / f"{name}.json").read_text()).get("items")
    except (OSError, ValueError):
        empty = False
    opts = ["--permission-mode", "acceptEdits",
            "--append-system-prompt", (SYSTEM + style_note() + (INTERVIEW if empty else "")).replace("{name}", name).replace("{who}", S.WHO)
            .replace("{proj}", str(PROJ.root)).replace("{projfolder}", PROJ.root.name).replace("{app}", str(ROOT)), "--add-dir", str(ROOT),
            "--allowedTools", "Read", "Edit", "Write", "Glob", "Grep", "Bash(ffmpeg:*)", "Bash(ffprobe:*)",
            f"Bash(python3 {ROOT / 'edits' / 'start.py'}:*)", f"Bash(python3 \"{ROOT / 'edits' / 'start.py'}\":*)",
            f"Bash(python3 \"{ROOT / 'edits' / 'look.py'}\":*)", f"Bash(python3 {ROOT / 'edits' / 'look.py'}:*)",
            f"Bash(python3 \"{ROOT / 'edits' / 'listen.py'}\":*)", f"Bash(python3 {ROOT / 'edits' / 'listen.py'}:*)",
            f"Bash(python3 \"{ROOT / 'edits' / 'words.py'}\":*)", f"Bash(python3 {ROOT / 'edits' / 'words.py'}:*)",
            f"Bash(python3 \"{ROOT / 'edits' / 'places.py'}\":*)", f"Bash(python3 {ROOT / 'edits' / 'places.py'}:*)",
            f"Bash(python3 \"{ROOT / 'edits' / 'storyboard.py'}\":*)", f"Bash(python3 {ROOT / 'edits' / 'storyboard.py'}:*)",
            f"Bash(python3 \"{ROOT / 'edits' / 'beats.py'}\":*)", f"Bash(python3 {ROOT / 'edits' / 'beats.py'}:*)"]

    # Speed (2026-12-02): skip add-ons and connectors for these runs. With them a
    # one-word answer took about 36 s (session-dots reads 11,000+ status files at every step); without, about 3 s.
    opts += ["--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--setting-sources", "project,local"]
    base = [CLAUDE, "-p", prompt, "--output-format", "json"] + opts
    env = {**os.environ, "CLAUDE_CODE_PLUGIN_DIRS": ""}

    def go(cmd):
        try:
            r = subprocess.run(cmd, cwd=PROJ.root, capture_output=True, text=True, timeout=900, env=env)
            return json.loads(r.stdout or "{}")
        except Exception as e:  # noqa
            return {"is_error": True, "result": str(e)}

    d = None
    # A new My style (or name) means a fresh Claude, so it gets the new instructions
    key = (str(PROJ.root), name, "interview" if empty else "edit", hash(S.my_style() + S.WHO))
    with LIVE_LOCK:
        lc = LIVE_CLAUDE.get(key)
        for k in [k for k in LIVE_CLAUDE if k[:2] == key[:2] and k != key]:  # the other mode for this video
            LIVE_CLAUDE.pop(k).close()
        if not (lc and lc.alive()):
            try:
                lc = LiveClaude(key, [CLAUDE, "-p"] + opts + (["--resume", st["session"]] if st.get("session") else []), PROJ.root, env)
                LIVE_CLAUDE[key] = lc
            except Exception:
                lc = None
    if warm_only:  # Ask Claude was just opened: start Claude now, so the first answer is quick too
        return {"ok": bool(lc)}
    if lc:
        d = lc.ask(prompt)
        if lc.stopped:
            with LIVE_LOCK:
                if LIVE_CLAUDE.get(key) is lc:
                    LIVE_CLAUDE.pop(key)
            reply = "Stopped."
            st["log"] = (st["log"] + [{"who": "you", "text": message}, {"who": "claude", "text": reply, "ok": True}])[-100:]
            f.write_text(json.dumps(st, ensure_ascii=False, indent=1))
            return {"ok": True, "reply": reply, "stopped": True}
        if not d or d.get("is_error"):
            with LIVE_LOCK:
                LIVE_CLAUDE.pop(key, None)
            lc.close()
            if d and "auth" in str(d.get("result", "")).lower():
                pass  # signed out: the message below explains
            else:
                d = None
    if d is None:
        d = go(base + (["--resume", st["session"]] if st.get("session") else []))
    if d.get("is_error") and st.get("session") and "auth" not in str(d.get("result", "")).lower():
        d = go(base)  # the old conversation couldn't be picked up; start a fresh one
    reply = d.get("result") or "Something went wrong. Try again."
    ok = not d.get("is_error")
    if not ok and ("auth" in reply.lower() or "login" in reply.lower()):
        reply = ("I'm signed out on this Mac, so I can't answer here yet. Open Terminal, type claude and press Return, "
                 "then type /login and follow the steps. Then try again.")
    if d.get("session_id") and ok:
        st["session"] = d["session_id"]
    st["log"] = (st["log"] + [{"who": "you", "text": message}, {"who": "claude", "text": reply, "ok": ok}])[-100:]
    f.write_text(json.dumps(st, ensure_ascii=False, indent=1))
    return {"ok": ok, "reply": reply}
# ---------- My Projects ----------
def my_projects():
    """Every project, newest work first, with its videos and the space it takes (measured in the background)."""
    out = []
    for p in paths.all_projects():
        info = p.info()
        titles = []
        for n in p.video_names():
            try:
                titles.append({"name": n, "title": json.loads((p.videos / f"{n}.json").read_text()).get("title") or n})
            except (OSError, ValueError):
                titles.append({"name": n, "title": n})
        out.append({"folder": p.name, "title": info.get("title") or p.name, "status": p.status,
                    "archived": info.get("archived", ""), "videos": titles, "open": p.root == PROJ.root,
                    "bytes": SIZES.get(str(p.root)), "when": max((f.stat().st_mtime for f in p.videos.glob("*.json")), default=0)})
    threading.Thread(target=measure, daemon=True).start()
    out.sort(key=lambda x: (x["status"] == "archived", -x["when"]))
    return out


def cover(folder, video=""):
    """A 640 px picture of a video's first shot, kept in .project/covers so archived projects still have one.
    With no video, the project's first video. Made the first time it's asked for."""
    match = [x for x in paths.all_projects() if x.name == folder]
    if not match:
        return None
    p = match[0]
    video = video or next(iter(p.video_names()), "")
    if not re.fullmatch(r"[\w-]+", video or "-"):
        return None
    src_json = p.videos / f"{video}.json"
    if not src_json.exists():
        return None
    out = p.keep / "covers" / f"{video}.jpg"
    try:
        items = json.loads(src_json.read_text()).get("items", [])
    except ValueError:
        items = []
    first = items[0] if items else None
    tag = out.with_suffix(".src")  # remakes the picture when the video's first shot changes
    if out.exists() and tag.exists() and tag.read_text() == (first or {}).get("src", ""):
        return out
    if not first:
        return None
    media = p.media / first["src"].split("@")[0]  # a freeze frame ("clip.MOV@3.2") shows its clip
    if not media.exists():
        return out if out.exists() else None
    out.parent.mkdir(parents=True, exist_ok=True)
    ff = tools.ffmpeg()
    with tempfile.TemporaryDirectory() as d:
        if media.suffix.lower() in (".heic", ".jpg", ".jpeg", ".png"):
            subprocess.run(["qlmanage", "-t", "-s", "800", "-o", d, str(media)], capture_output=True)
            src = pathlib.Path(d) / (media.name + ".png")
            if not src.exists():
                return None
        else:
            src = pathlib.Path(d) / "f.png"
            at = float(first.get("in", 0)) + 1
            subprocess.run([ff, "-v", "error", "-y", "-ss", f"{at:.2f}", "-i", str(media), "-frames:v", "1", str(src)], capture_output=True)
            if not src.exists():
                return None
        subprocess.run([ff, "-v", "error", "-y", "-i", str(src), "-vf",
                        "scale=640:360:force_original_aspect_ratio=increase,crop=640:360", "-q:v", "4", str(out)], capture_output=True)
    tag.write_text(first.get("src", ""))
    return out if out.exists() else None


SIZES = {}


def measure():
    for p in paths.all_projects():
        SIZES[str(p.root)] = archive.size_of(p.root)


def start_ready():
    """An archived project was opened: rebuild its previews in the background (about 10 minutes)."""
    key = str(PROJ.root)
    if GETTING_READY.get(key, {}).get("state") == "running":
        return
    GETTING_READY[key] = {"state": "running", "started": datetime.datetime.now()}
    p = PROJ

    def go():
        GETTING_READY[key]["state"] = "done" if archive.ready(p) else "failed"
    threading.Thread(target=go, daemon=True).start()


def ready_status():
    r = GETTING_READY.get(str(PROJ.root))
    if PROJ.status != "archived" and (not r or r["state"] == "done"):
        return {"state": "ready", "project": PROJ.info().get("title") or PROJ.name, "folder": PROJ.name}
    if not r:  # archived, and no one asked to open it yet: the page shows My Projects
        return {"state": "archived", "project": PROJ.info().get("title") or PROJ.name, "folder": PROJ.name}
    done = sum(1 for _ in (WORK / "thumbs").glob("*")) if (WORK / "thumbs").exists() else 0
    total = sum(1 for f in MEDIA.iterdir() if f.is_file()) if MEDIA.exists() else 0
    return {"state": r["state"], "project": PROJ.info().get("title") or PROJ.name, "folder": PROJ.name,
            "mins": (datetime.datetime.now() - r["started"]).seconds // 60, "done": done, "total": total}


if __name__ == "__main__":
    print(f"Director: http://localhost:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
