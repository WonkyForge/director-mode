#!/usr/bin/env python3
"""Setup helper: gets this Mac ready for Director.

    python3 setup.py           set up everything that's missing (safe to run again any time)
    python3 setup.py check     only look, change nothing
    python3 setup.py update    get the newest version (keeps your own changes)

It uses helper programs already on the Mac when it finds them. Anything missing goes inside this
folder's own .tools folder, so nothing is spread around the Mac, no password is needed, and
deleting the editor folder removes it all. The two things that live elsewhere, like any Mac app:
the Mac app (in Applications) and a small note that teaches Claude about the editor (~/.claude/skills).
SETUP.md tells Claude how to walk a person through this.
Uses only what comes with Python 3, so it runs on a brand new Mac.
"""
import argparse, hashlib, json, os, pathlib, platform, shutil, subprocess, sys, tarfile, tempfile, time, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent
TOOLS = ROOT / ".tools"
ENV = TOOLS / "env"            # ffmpeg, whisper, and a Python with Playwright, from conda-forge
MAMBA = TOOLS / "mamba"        # the small installer that fetches them (micromamba)
BROWSERS = TOOLS / "browsers"  # the render browser (draws the words on screen)
MODEL = TOOLS / "whisper-model.bin"
MODEL_URL = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin"
MODEL_SHA = "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d"
STATUS = TOOLS / "setup-status.json"
SKILL_DIR = pathlib.Path.home() / ".claude" / "skills" / "director-mode"
CLAUDE_INSTALL = "https://claude.ai/install.sh"
# Where updates come from: the editor's GitHub page. A copy made with git clone already knows it;
# this is for copies that came as a zip. (AVE_UPDATE_FROM overrides it, for testing.)
UPDATE_FROM = os.environ.get("AVE_UPDATE_FROM") or "https://github.com/wonkyforge/director-mode.git"

# Free starter songs, so a first video isn't silent. All are public domain (CC0): free for any use,
# no credit needed. They come from the Internet Archive when someone sets up, so this folder never
# hands the files around itself. Each: (feel, song name, artist, Internet Archive item, file, fingerprint).
STARTER_FOLDER = "Free Starter Songs"
STARTER = [
    ("Upbeat", "Go to the Picnic", "Loyalty Freak Music", "LoyaltyFreakMusicPOSITIVEATTITUDE20170920175908839",
     "Loyalty_Freak_Music_-_01_-_Go_to_the_Picnic.mp3", "dbeaad7bb137f39f5d3e7ee5c83b2ac53f4963cc92f3d3fe6321c490e1760cf1"),
    ("Upbeat", "Sweet Sun", "Loyalty Freak Music", "LoyaltyFreakMusicPOSITIVEATTITUDE20170920175908839",
     "Loyalty_Freak_Music_-_04_-_Sweet_Sun.mp3", "0e78c97159d005e5727fb8c406c1613047f17bfe74450d37e941dafbfe0975fa"),
    ("Upbeat", "Ice Cream with You", "Loyalty Freak Music", "LoyaltyFreakMusicPOSITIVEATTITUDE20170920175908839",
     "Loyalty_Freak_Music_-_05_-_Ice_Cream_with_you.mp3", "3c4f6ee9c73ce0a3d2bbb545e0f5b050f5e6c1561b6518f758388e09ffaa59d9"),
    ("Upbeat", "Yippee", "Loyalty Freak Music", "LoyaltyFreakMusicPOSITIVEATTITUDE20170920175908839",
     "Loyalty_Freak_Music_-_08_-_Yippee_.mp3", "6e227853ce8ef7094aa3847f62e8c032794ff45a46d5e3d510d69eccc8b6d564"),
    ("Calm", "Red Hair, Blue Sky", "Monplaisir", "Monplaisir-RelaxingUkulele",
     "Monplaisir - Relaxing Ukulele - 01 Red Hair, Blue Sky.mp3", "e9c8d873a8aff3c4993785ea4527ed137e14a7679bb054ee835ed26c5584f190"),
    ("Calm", "Sincere Love", "Monplaisir", "Monplaisir-RelaxingUkulele",
     "Monplaisir - Relaxing Ukulele - 02 Sincere Love.mp3", "45075923658644b3a06eaf77083d884b1f44c3324248691f1e783c7353d1ceb8"),
    ("Calm", "On the Road", "Monplaisir", "Monplaisir-RelaxingUkulele",
     "Monplaisir - Relaxing Ukulele - 06 On the road, looking at your feet.mp3", "ad02eca7c7dfb8b3d014bd0936a669022b4c33119e7605785c55307466480108"),
    ("Calm", "Sugar and Coffee", "Loyalty Freak Music", "loyalty-freak-music-lofi-ambient-songs",
     "Loyalty Freak Music - LOFI AMBIENT SONGS ! - 08 Lack of Color - Sugar and coffee.mp3", "e78b083a8bb3a81e86c7a294b44c1ce60b4edf9e3d81061f67d14eb72901e025"),
    ("Heartfelt", "No Place Like Home", "Monplaisir", "Monplaisir-AmericanDreamsOriginalSoundtrack",
     "Monplaisir - American Dreams Original Soundtrack - 02 There is no place like Home.mp3", "3459c69966ce654d7c608517b4cd596c8e1162bb56c6bca86fea41a086c0f0cb"),
    ("Heartfelt", "To Start Again", "Monplaisir", "Monplaisir-AmericanDreamsOriginalSoundtrack",
     "Monplaisir - American Dreams Original Soundtrack - 17 To Start Again.mp3", "e6c304cdf7e7449006873ac7fdaf1182022160aefc44918f03f1d873340c0948"),
    ("Heartfelt", "Brotherhood", "Monplaisir", "Monplaisir-AmericanDreamsOriginalSoundtrack",
     "Monplaisir - American Dreams Original Soundtrack - 15 Brotherhood.mp3", "44e1bd41ed2cd67449214c159b71afc4f23f9101fccfbaeab59204c638d3b5c3"),
    ("Heartfelt", "The Rise, the Walk, the Hope", "Monplaisir",
     "monplaisirchillandambiantsongsfrommonplaisirciesprojectsundercreativecommons0andpublicdomain",
     "Monplaisir_-_05_-_Sky_5__The_Rise_The_Walk_The_Hope.mp3", "87592e22b700727812c2e8736c91927df0d91bf42fc4210de035729ebcaece8d"),
]

sys.path.insert(0, str(ROOT / "edits"))
import tools  # noqa: E402  (where the helper programs are; also puts .tools on PATH)


def say(line=""):
    print(line, flush=True)


def run(cmd, timeout=None, env=None, cwd=None):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env, cwd=cwd)
        return r.returncode, (r.stdout or "") + (r.stderr or "")
    except (OSError, subprocess.TimeoutExpired) as e:
        return 1, str(e)


def download(url, dest, what, sha=None, quiet=False):
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": "director-mode-setup"})
    with urllib.request.urlopen(req, timeout=60) as r, open(part, "wb") as f:
        total = int(r.headers.get("Content-Length") or 0)
        got, shown, h = 0, -1, hashlib.sha256()
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk); h.update(chunk); got += len(chunk)
            if total and not quiet:
                pct = got * 100 // total // 10 * 10
                if pct != shown and pct % 20 == 0:
                    say(f"    {what}: {pct}%"); shown = pct
    if sha and h.hexdigest() != sha:
        part.unlink()
        raise RuntimeError(f"{what} didn't download correctly (it doesn't match). Try again.")
    part.replace(dest)


# ---------- each piece: check() says (ready, note); fix() sets it up ----------

def check_mac():
    if sys.platform != "darwin":
        return False, "The editor runs on a Mac only for now."
    ver = tuple(int(x) for x in (platform.mac_ver()[0] or "0").split(".")[:2] + ["0"])[:2]
    if ver < (13, 0):
        return False, f"This Mac has macOS {platform.mac_ver()[0]}; the editor needs macOS 13 (Ventura) or newer."
    free = shutil.disk_usage(str(ROOT)).free / 1e9
    chip = "Apple chip" if platform.machine() == "arm64" else "Intel chip"
    if free < 3:
        return False, f"Only {free:.1f} GB free. Setup needs about 3 GB (and videos need room too)."
    return True, f"macOS {platform.mac_ver()[0]}, {chip}, {free:.0f} GB free"


def check_ffmpeg():
    ff, fp = tools.find("ffmpeg"), tools.find("ffprobe")
    if ff and fp:
        return True, f"found ({where(ff)})"
    return False, "missing"


def check_whisper():
    w = tools.find("whisper-cli")
    return (True, f"found ({where(w)})") if w else (False, "missing")


def check_model():
    m = tools.whisper_model()
    return (True, f"found ({where(m)})") if m else (False, "missing")


def render_test(py, env=None):
    code = ("from playwright.sync_api import sync_playwright\n"
            "with sync_playwright() as p:\n b = p.chromium.launch(); b.close()\nprint('OK')")
    c, out = run([py, "-c", code], timeout=90, env=env)
    return c == 0 and "OK" in out, out


def check_render():
    py = tools.render_python()
    if py == sys.executable:
        return False, "missing"
    ok, out = render_test(py)
    if ok:
        return True, f"found ({where(py)})"
    return False, "the browser part is missing" if "Executable doesn't exist" in out or "install" in out else "not working yet"


def claude_env():
    # A copy of the surroundings without the marks of the Claude that's running this, so the test is like the editor's
    return {k: v for k, v in os.environ.items() if not k.startswith(("CLAUDECODE", "CLAUDE_CODE_"))}


def check_claude():
    c = tools.find("claude") or (tools.claude() if pathlib.Path(tools.claude()).exists() else None)
    if not c:
        return False, "missing"
    code, out = run([c, "-p", "Reply with just the word OK", "--output-format", "json", "--strict-mcp-config",
                     "--mcp-config", '{"mcpServers":{}}', "--setting-sources", "local"],
                    timeout=120, env=claude_env(), cwd=tempfile.gettempdir())
    try:
        res = json.loads(out.strip().splitlines()[-1])
        if not res.get("is_error"):
            return True, f"found and signed in ({where(c)})"
    except (ValueError, IndexError):
        pass
    return False, "needs sign-in"


def check_settings():
    import importlib
    if not (ROOT / "settings.json").exists():
        return False, "missing"
    import settings  # noqa
    importlib.reload(settings)
    if not settings.PROJECTS.exists():
        return False, "My Video Projects folder missing"
    return True, f"projects go in {settings.PROJECTS}"


def starter_dir():
    import importlib, settings
    importlib.reload(settings)
    return settings.MUSIC / STARTER_FOLDER


def check_music():
    if not (ROOT / "settings.json").exists():
        return False, "missing"
    d = starter_dir()
    have = sum((d / feel / f"{name}.m4a").exists() for feel, name, *_ in STARTER)
    if have == len(STARTER):
        return True, f"{have} free songs ({where(d)})"
    return False, "missing" if not have else f"{have} of {len(STARTER)} songs"


LISTEN = TOOLS / "listen"  # the song listener's own small Python (edits/listen.py)
LISTEN_PARTS = ["numpy", "librosa", "soundfile", "torch", "transformers"]
CLAP_DIR = TOOLS / "hf" / "hub" / "models--laion--clap-htsat-unfused"


def check_listen():
    py = tools.listen_python()
    if not py:
        return False, "missing"
    c, out = run([py, "-c", "import librosa, torch, transformers; print('OK')"], timeout=120)
    if c or "OK" not in out:
        return False, "not working yet"
    if not any(CLAP_DIR.glob("snapshots/*/config.json")):
        return False, "the listening model is missing"
    return True, f"ready ({where(LISTEN)})"


def new_python():
    """A Python 3.10 to 3.12 for the optional add-ons (their parts need one). Looks in the usual places, including
    Homebrew's own folders, which aren't always on the search path (an add-on failed from the panel that way, 2026-12-21)."""
    v = [f"3.{n}" for n in (12, 11, 10)]
    places = [tools.render_python(), str(ENV / "bin" / "python")] + [shutil.which("python" + x) for x in v] + \
             [f"{b}/opt/python@{x}/bin/python{x}" for x in v for b in ("/opt/homebrew", "/usr/local")]
    for py in places:
        if py and pathlib.Path(py).exists():
            c, out = run([py, "-c", "import sys; print((3, 10) <= sys.version_info[:2] <= (3, 12))"])
            if not c and "True" in out:
                return py
    raise RuntimeError("This Mac needs a newer Python (3.10 to 3.12) for this. Ask Claude to add one.")


def fix_listen():
    """A small Python just for listening: a sound library (librosa) and a free AI model (CLAP) that matches
    sounds to words like "calm" or "acoustic guitar". About 1.3 GB plus a 600 MB model, all inside .tools."""
    base = new_python()
    if not (LISTEN / "bin" / "python").exists():
        c, out = run([base, "-m", "venv", str(LISTEN)], timeout=300)
        if c:
            raise RuntimeError("Couldn't make a place for the song listener:\n" + out[-600:])
    py = str(LISTEN / "bin" / "python")
    say("    Getting the song listener's parts (about 1.3 GB)...")
    run([py, "-m", "pip", "install", "-q", "--upgrade", "pip"], timeout=600)
    c, out = run([py, "-m", "pip", "install", "-q", *LISTEN_PARTS], timeout=3600)
    if c:
        raise RuntimeError("The song listener's parts didn't install (an older Mac may not support them):\n" + out[-600:])
    say("    Getting the listening model (about 600 MB)...")
    c, out = run([py, str(ROOT / "edits" / "listen.py"), "prepare"], timeout=3600)
    if c:
        raise RuntimeError("The listening model didn't download:\n" + out[-600:])
    say("    Listening to the songs in your music folder (a few seconds each)...")
    run([py, str(ROOT / "edits" / "listen.py"), "all"], timeout=7200)


VOICE = TOOLS / "voice"  # the optional voice and music splitter's own Python (edits/voice.py)
VOICE_PARTS = ["demucs", "soundfile", "torchaudio<2.9"]  # newer torchaudio needs an extra part to save sound files


def check_voice():
    py = tools.voice_python()
    if not py:
        return False, "not added (optional)"
    c, out = run([py, "-c", "import demucs, torch; print('OK')"], timeout=180)
    return (True, f"ready ({where(pathlib.Path(py).parent.parent)})") if not c and "OK" in out else (False, "not working yet")


def fix_voice():
    """Demucs, a free open-source tool that splits a voice from the music under it. About 1.5 GB inside .tools.
    Only added when someone asks (python3 setup.py voice); never part of the normal setup."""
    base = new_python()
    if not (VOICE / "bin" / "python").exists():
        c, out = run([base, "-m", "venv", str(VOICE)], timeout=300)
        if c:
            raise RuntimeError("Couldn't make a place for the voice splitter:\n" + out[-600:])
    py = str(VOICE / "bin" / "python")
    say("    Getting the voice splitter's parts (about 1.5 GB)...")
    run([py, "-m", "pip", "install", "-q", "--upgrade", "pip"], timeout=600)
    c, out = run([py, "-m", "pip", "install", "-q", *VOICE_PARTS], timeout=3600)
    if c:
        raise RuntimeError("The voice splitter's parts didn't install (an older Mac may not support them):\n" + out[-600:])
    say("    Getting its model (about 80 MB)...")
    env = dict(os.environ, TORCH_HOME=str(TOOLS / "torch"))
    c, out = run([py, "-c", "from demucs.pretrained import get_model; get_model('htdemucs'); print('OK')"], timeout=3600, env=env)
    if c or "OK" not in out:
        raise RuntimeError("The voice splitter's model didn't download:\n" + out[-600:])


def add_voice():
    say("Director: adding the voice and music splitter (optional, free)")
    ok, note = check_voice()
    if not ok:
        try:
            fix_voice()
        except Exception as e:  # noqa: BLE001
            say(f"    Problem: {e}")
        ok, note = check_voice()
    say(f"{'✓' if ok else '✗'} Voice and music splitter: {note}")
    return 0 if ok else 1


CLEAN = TOOLS / "clean"  # the optional voice clean-up's own Python (edits/clean.py)
CLEAN_PARTS = ["torch==2.8.0", "torchaudio==2.8.0", "torchvision==0.23.0", "numpy<2", "librosa", "omegaconf", "resampy", "scipy", "soundfile",
               "rich", "tqdm", "tabulate", "pandas", "matplotlib", "celluloid"]  # newer torch and numpy break the tool
CLEAN_MODEL = "https://huggingface.co/ResembleAI/resemble-enhance/resolve/main/enhancer_stage2/"


def check_clean():
    py = tools.clean_python()
    if not py:
        return False, "not added (optional)"
    if not (pathlib.Path(py).parent.parent / "model" / "enhancer_stage2" / "ds" / "G" / "default" / "mp_rank_00_model_states.pt").exists():
        return False, "its model is missing"
    c, out = run([py, "-c", "import resemble_enhance, torch; print('OK')"], timeout=180)
    return (True, f"ready ({where(pathlib.Path(py).parent.parent)})") if not c and "OK" in out else (False, "not working yet")


def fix_clean():
    """Resemble Enhance, a free open-source tool that takes room echo and hiss out of a voice. About 1.7 GB inside .tools.
    Only added when someone asks (python3 setup.py clean); never part of the normal setup."""
    base = new_python()
    if not (CLEAN / "bin" / "python").exists():
        c, out = run([base, "-m", "venv", str(CLEAN)], timeout=300)
        if c:
            raise RuntimeError("Couldn't make a place for the voice clean-up:\n" + out[-600:])
    py = str(CLEAN / "bin" / "python")
    say("    Getting the voice clean-up's parts (about 1 GB)...")
    run([py, "-m", "pip", "install", "-q", "--upgrade", "pip"], timeout=600)
    c, out = run([py, "-m", "pip", "install", "-q", "--no-deps", "resemble-enhance"], timeout=1800)  # --no-deps: its own list asks for a training part that won't install on a Mac
    if not c:
        c, out = run([py, "-m", "pip", "install", "-q", *CLEAN_PARTS], timeout=3600)
    if c:
        raise RuntimeError("The voice clean-up's parts didn't install (an older Mac may not support them):\n" + out[-600:])
    say("    Getting its model (about 700 MB)...")
    for part in ("hparams.yaml", "ds/G/default/mp_rank_00_model_states.pt"):
        f = CLEAN / "model" / "enhancer_stage2" / part
        if not f.exists():
            f.parent.mkdir(parents=True, exist_ok=True)
            c, out = run(["curl", "-sfL", "-o", str(f), CLEAN_MODEL + part], timeout=3600)
            if c:
                f.unlink(missing_ok=True)
                raise RuntimeError("The voice clean-up's model didn't download:\n" + out[-600:])


def add_clean():
    say("Director: adding the voice clean-up (optional, free)")
    ok, note = check_clean()
    if not ok:
        try:
            fix_clean()
        except Exception as e:  # noqa: BLE001
            say(f"    Problem: {e}")
        ok, note = check_clean()
    say(f"{'✓' if ok else '✗'} Voice clean-up: {note}")
    return 0 if ok else 1


def check_skill():
    f = SKILL_DIR / "SKILL.md"
    if f.exists() and str(ROOT) in f.read_text():
        return True, f"installed ({where(f)})"
    return False, "missing"


def app_path(folder):
    return pathlib.Path(folder).expanduser() / "Director.app"


def check_app(folder):
    for d in ([folder] if folder else ["/Applications", "~/Applications"]):
        a = app_path(d)
        txt = a / "Contents" / "Resources" / "editor-folder.txt"
        if txt.exists() and pathlib.Path(txt.read_text().strip()).resolve() == ROOT:
            return True, f"installed ({where(a)})"
    return False, "missing"


def where(p):
    p = str(p)
    if p.startswith(str(ROOT)):
        return "inside the editor folder"
    return p.replace(str(pathlib.Path.home()), "~")


# ---------- setting things up ----------

def micromamba():
    mm = MAMBA / "bin" / "micromamba"
    if not mm.exists():
        plat = "osx-arm64" if platform.machine() == "arm64" else "osx-64"
        say("    Getting the installer (micromamba, about 15 MB)...")
        with tempfile.TemporaryDirectory() as d:
            t = pathlib.Path(d) / "mm.tar.bz2"
            download(f"https://micro.mamba.pm/api/micromamba/{plat}/latest", t, "installer")
            with tarfile.open(t) as tf:
                member = tf.getmember("bin/micromamba")
                tf.extract(member, str(MAMBA))
        mm.chmod(0o755)
    return mm


def conda_install(pkgs):
    """Fetch packages from conda-forge (a big free library of open-source programs) into .tools/env."""
    mm = micromamba()
    env = {**os.environ, "MAMBA_ROOT_PREFIX": str(MAMBA)}
    verb = "install" if (ENV / "conda-meta").exists() else "create"
    say(f"    Downloading {', '.join(pkgs)} (a few hundred MB, can take several minutes)...")
    code, out = run([str(mm), verb, "-y", "-p", str(ENV), "-c", "conda-forge", "--override-channels"] + pkgs, env=env)
    if code:
        raise RuntimeError("The download didn't finish:\n" + out[-800:])
    run([str(mm), "clean", "-a", "-y"], env=env)  # throw away the downloaded package files, keep what's installed
    # whisper's program has gone by a few names; make sure "whisper-cli" works
    b = TOOLS / "bin"
    b.mkdir(parents=True, exist_ok=True)
    if not (ENV / "bin" / "whisper-cli").exists():
        for alt in ("whisper-cpp", "whisper", "main"):
            if (ENV / "bin" / alt).exists() and not (b / "whisper-cli").exists():
                (b / "whisper-cli").symlink_to(ENV / "bin" / alt)


def fix_tools(need):
    pkgs = []
    if "ffmpeg" in need:
        pkgs.append("ffmpeg")
    if "whisper" in need:
        pkgs.append("whisper.cpp")
    if "render" in need and not (ENV / "bin" / "python").exists():
        pkgs += ["python=3.12", "pip"]
    if pkgs:
        conda_install(pkgs)
    if "render" in need:
        py = tools.render_python()
        if run([py, "-c", "import playwright"])[0]:
            # conda-forge's "playwright" is the Node.js one, so the Python one comes from PyPI (Python's package library)
            say("    Getting Playwright for Python...")
            code, out = run([py, "-m", "pip", "install", "--disable-pip-version-check", "-q", "playwright"])
            if code:
                raise RuntimeError("Playwright didn't install:\n" + out[-800:])
        own = py.startswith(str(TOOLS))
        env = dict(os.environ)
        if own:
            env["PLAYWRIGHT_BROWSERS_PATH"] = str(BROWSERS)
            os.environ["PLAYWRIGHT_BROWSERS_PATH"] = str(BROWSERS)
        say("    Getting the browser that draws the words on screen (about 100 MB)...")
        code, out = run([py, "-m", "playwright", "install", "chromium", "--only-shell"], env=env)
        if code:
            raise RuntimeError("The browser didn't install:\n" + out[-800:])


def fix_model():
    say("    Downloading the speech-to-words model (about 490 MB)...")
    download(MODEL_URL, MODEL, "speech model", sha=MODEL_SHA)


def fix_claude():
    if not (tools.find("claude") or pathlib.Path(tools.claude()).exists()):
        say("    Installing Claude Code (Anthropic's official installer)...")
        code, out = run(["/bin/bash", "-c", f"curl -fsSL {CLAUDE_INSTALL} | bash"], timeout=600)
        if code:
            raise RuntimeError("Claude Code didn't install:\n" + out[-800:])
    # Signing in is the person's own step (SETUP.md explains it), so nothing more to do here


def fix_settings():
    s = ROOT / "settings.json"
    if not s.exists():
        shutil.copy(ROOT / "settings.example.json", s)
    import importlib, settings
    importlib.reload(settings)
    settings.PROJECTS.mkdir(parents=True, exist_ok=True)


def fix_music():
    """Downloads each missing song, checks it's the right file, and evens out the loudness so they all match."""
    import urllib.parse
    d = starter_dir()
    ff = tools.ffmpeg()
    say(f"    Downloading {len(STARTER)} free starter songs (about 50 MB)...")
    with tempfile.TemporaryDirectory() as tmp:
        for i, (feel, name, artist, item, file, sha) in enumerate(STARTER, 1):
            out = d / feel / f"{name}.m4a"
            if out.exists():
                continue
            raw = pathlib.Path(tmp) / f"song{i}.mp3"
            download(f"https://archive.org/download/{item}/{urllib.parse.quote(file)}", raw, name, sha=sha)
            code, info = run([ff, "-hide_banner", "-i", str(raw), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
                              "-f", "null", "-"], timeout=300)
            try:
                m = json.loads(info[info.rindex("{"):info.rindex("}") + 1])
                norm = (f"loudnorm=I=-16:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
                        f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
            except (ValueError, KeyError):
                norm = "loudnorm=I=-16:TP=-1.5:LRA=11"
            out.parent.mkdir(parents=True, exist_ok=True)
            part = out.with_name(out.stem + ".part.m4a")
            code, info = run([ff, "-hide_banner", "-y", "-i", str(raw), "-map", "0:a", "-vn", "-af", norm, "-ar", "44100", "-c:a", "aac",
                              "-b:a", "192k", "-metadata", f"title={name}", "-metadata", f"artist={artist}",
                              "-metadata", "comment=Public domain (CC0), free for any use", str(part)], timeout=300)
            if code:
                raise RuntimeError(f"Couldn't get {name} ready:\n" + info[-500:])
            part.replace(out)
            say(f"    {i} of {len(STARTER)}: {feel} / {name}")
    lines = ["Free starter songs for Director", "",
             "All of these are public domain (CC0): free to use in any video, even ones you post or sell,",
             "and no credit is needed. Add your own songs any time; they show up in the editor too.", ""]
    for feel, name, artist, item, *_ in STARTER:
        lines.append(f"{feel} / {name}, by {artist}: https://archive.org/details/{item}")
    (d / "About these songs.txt").write_text("\n".join(lines) + "\n")


import starter  # noqa: E402  (the starter pack: town list, free clips and photos, the sample video)
SAMPLE_MADE = TOOLS / "sample-made.txt"  # once made, the sample isn't made again (people may delete it)


def check_places():
    if starter.PLACES.exists() and starter.PLACES.stat().st_size > 1_000_000:
        return True, "ready"
    return False, "missing (maps still work, but each place is looked up online)"


def fix_places():
    say("    Downloading the town list from GeoNames (about 6 MB)...")
    with tempfile.TemporaryDirectory() as tmp:
        z = pathlib.Path(tmp) / "cities5000.zip"
        download(starter.PLACES_URL, z, "Town list")
        n = starter.build_places(z)
    say(f"    {n:,} towns and cities")


def sample_project():
    import importlib, settings
    importlib.reload(settings)
    import paths
    importlib.reload(paths)
    hit = [p for p in paths.all_projects() if p.name == paths.clean_name(starter.SAMPLE_TITLE)]
    return paths, (hit[0] if hit else None)


def check_sample():
    if not (ROOT / "settings.json").exists():
        return False, "missing"
    if SAMPLE_MADE.exists():
        return True, "made"
    _, p = sample_project()
    if p and (p.root / "Videos" / "video1.json").exists() and all((p.media / f).exists() for f, *_ in starter.PACK):
        return True, f"{starter.SAMPLE_TITLE} ({where(p.root)})"
    return False, "missing"


def fix_sample():
    """Downloads the free clips and photos from Pexels, makes them into the sample project, and writes its video."""
    paths, _ = sample_project()
    first = not paths.LAST.exists()  # a brand new person: open the sample in the editor
    say(f"    Downloading {len(starter.PACK)} free clips and photos from Pexels (about 33 MB)...")
    with tempfile.TemporaryDirectory() as tmp:
        for n, (f, _pid, url, sha) in enumerate(starter.PACK, 1):
            download(url, pathlib.Path(tmp) / f, f, sha=sha, quiet=True)
            if n % 4 == 0:
                say(f"    {n} of {len(starter.PACK)}")
        say("    Making the sample video (a minute or two)...")
        code, out = run([sys.executable, str(ROOT / "edits" / "start.py"), tmp, "--project", starter.SAMPLE_TITLE, "--keep-open"],
                        timeout=1800, cwd=str(ROOT))
        if code:
            raise RuntimeError("Couldn't make the sample project:\n" + out[-500:])
    _, p = sample_project()
    if not p:
        raise RuntimeError("The sample project didn't appear.")
    starter.write_sample(p.root)
    if first:
        paths.set_current(p)
    TOOLS.mkdir(exist_ok=True)
    SAMPLE_MADE.write_text(f"{time.strftime('%Y-%m-%d')} {p.root}\n")


def retire_old_name():
    """The editor used to be called "AI Video Editor", then "Director Mode". Move those apps and the old skill to the Trash if they belong to this folder."""
    trash = pathlib.Path.home() / ".Trash"
    stamp = time.strftime("%Y-%m-%d")
    olds = []
    for d in ("/Applications", "~/Applications"):
        a = pathlib.Path(d).expanduser() / "AI Video Editor.app"
        txt = a / "Contents" / "Resources" / "editor-folder.txt"
        if txt.exists() and pathlib.Path(txt.read_text().strip()).resolve() == ROOT:
            olds.append((a, f"AI Video Editor (old, replaced {stamp}).app"))
        a = pathlib.Path(d).expanduser() / "Director Mode.app"
        txt = a / "Contents" / "Resources" / "editor-folder.txt"
        if txt.exists() and pathlib.Path(txt.read_text().strip()).resolve() == ROOT:
            olds.append((a, f"Director Mode (old, replaced {stamp}).app"))
    sk = pathlib.Path.home() / ".claude" / "skills" / "ai-video-editor"
    if (sk / "SKILL.md").exists() and str(ROOT) in (sk / "SKILL.md").read_text():
        olds.append((sk, f"ai-video-editor skill (old, replaced {stamp})"))
    for src, name in olds:
        try:
            trash.mkdir(exist_ok=True)
            shutil.move(str(src), str(trash / name))
            say(f"    Moved the old-named {src.name} to the Trash (it's called Director now).")
        except OSError as e:
            say(f"    Couldn't move the old {src.name} to the Trash: {e}")


def fix_skill():
    SKILL_DIR.mkdir(parents=True, exist_ok=True)
    text = (ROOT / "setup" / "skill-template.md").read_text().replace("{EDITOR}", str(ROOT))
    (SKILL_DIR / "SKILL.md").write_text(text)


def fix_app(folder):
    if not shutil.which("swiftc"):
        raise RuntimeError("Building the Mac app needs Apple's command line tools. "
                           "Double-click \"Open Director.command\" in the editor folder instead.")
    cmd = ["/bin/zsh", str(ROOT / "app" / "make-app.sh")] + ([str(pathlib.Path(folder).expanduser())] if folder else [])
    code, out = run(cmd, timeout=600)
    if code:
        raise RuntimeError("The Mac app didn't build:\n" + out[-800:])


# ---------- getting the newest version (python3 setup.py update) ----------
# The person's own changes (often made by their Claude) are saved first as "My changes", then the new
# version is merged in. Their settings, style notes, music and projects aren't part of this at all.
# If an update and their changes touch the same lines, nothing is changed and it says which files clash.

def git(*args, check=False):
    code, out = run(["git", "-c", "user.name=Director", "-c", "user.email=editor@localhost",
                     "-c", "advice.detachedHead=false", *args], timeout=600, cwd=ROOT)
    if check and code:
        raise RuntimeError("git " + " ".join(args[:2]) + " didn't work:\n" + out[-600:])
    return code, out.strip()


def name_for_saves():
    """git won't save without a name. If this copy has none, give it a plain one (only for this folder)."""
    if not git("config", "--get", "user.email")[1]:
        run(["git", "config", "user.name", "Director"], cwd=ROOT)
        run(["git", "config", "user.email", "editor@localhost"], cwd=ROOT)


def save_my_changes(why):
    git("add", "-A", check=True)
    if git("diff", "--cached", "--quiet")[0]:
        git("commit", "-q", "-m", f"My changes ({why}, {time.strftime('%Y-%m-%d')})", check=True)
        return True
    return False


def adopt(source):
    """A copy from a zip has no history. Find the version it came from, then save its differences as My changes."""
    say("    This copy came as a zip, so first finding which version it is...")
    git("init", "-q", "-b", "main", check=True)
    git("remote", "add", "origin", source, check=True)
    git("fetch", "-q", "origin", check=True)
    git("add", "-A", check=True)
    mine = git("write-tree", check=True)[1]
    best = None
    for c in git("rev-list", "--max-count=300", "origin/HEAD" if git("rev-parse", "-q", "--verify", "origin/HEAD")[0] == 0 else "origin/main")[1].split():
        n = len(git("diff", "--name-only", c, mine)[1].splitlines())
        if best is None or n < best[1]:
            best = (c, n)
        if n == 0:
            break
    if not best:
        raise RuntimeError("Couldn't find any version of the editor at " + source)
    git("reset", "-q", "--soft", best[0], check=True)
    if save_my_changes("from before updates were set up"):
        say(f"    Found it. {best[1]} file(s) here were changed from that version; saved them as your changes.")


def busy():
    code, out = run(["pgrep", "-f", "edits/render.py"])
    return code == 0


def my_changes_note():
    """The person's own list of changes (my-changes.md, never part of an update): how many, by name."""
    sys.path.insert(0, str(ROOT / "edits"))
    try:
        import mychanges
        return [e["name"] for e in mychanges.entries()]
    except Exception:
        return []


def update():
    say("Director: getting the newest version")
    if not shutil.which("git") or run(["git", "--version"])[0]:
        say("NEEDS ATTENTION: Updates need Apple's command line tools (git). If a window asks to install them, click Install, then try again.")
        return 1
    if busy():
        say("NEEDS ATTENTION: A video is being made right now. Try again when it's done.")
        return 1
    has_git = (ROOT / ".git").exists()
    source = (git("remote", "get-url", "origin")[1] if has_git and git("remote", "get-url", "origin")[0] == 0 else "") or UPDATE_FROM
    if not source:
        say("NEEDS ATTENTION: This copy doesn't know where updates come from yet (no GitHub link).")
        return 1
    try:
        if not has_git:
            adopt(source)
        elif (ROOT / ".git" / "MERGE_HEAD").exists():
            say("NEEDS ATTENTION: An earlier update is still being fitted together with your changes. Finish it "
                "(git add -A, then git commit --no-edit) or undo it (git merge --abort), then update again.")
            return 1
        name_for_saves()
        if save_my_changes("saved before updating"):
            say("    Saved your own changes first, so nothing of yours gets lost.")
        git("fetch", "-q", "origin", check=True)
        new = "origin/HEAD" if git("rev-parse", "-q", "--verify", "origin/HEAD")[0] == 0 else "origin/main"
        before = git("rev-parse", "HEAD", check=True)[1]
        coming = git("log", "--oneline", "--no-merges", f"HEAD..{new}")[1].splitlines()
        if not coming:
            say("ALL SET: You already have the newest version.")
            return 0
        say(f"    {len(coming)} update(s) to bring in...")
        code, out = git("merge", "--no-edit", "-q", new)
        if code:
            clash = git("diff", "--name-only", "--diff-filter=U")[1].splitlines()
            git("merge", "--abort")
            say("CLASH: The update and your own changes both changed the same part of: " + ", ".join(clash or ["(unknown)"]))
            say("Nothing was changed. SETUP.md (Updating) says how Claude can fit them together.")
            if my_changes_note():
                say("    my-changes.md says what each of your changes is for, so they can be kept.")
            return 2
    except RuntimeError as e:
        say(f"NEEDS ATTENTION: {e}")
        return 1
    say("    What's new:")
    for line in coming[:15]:
        say("      " + line.split(" ", 1)[-1])
    changed = git("diff", "--name-only", before, "HEAD")[1].splitlines()
    if not os.environ.get("AVE_UPDATE_TEST"):  # the update test only checks the merge and the notes
        say()
        say("Checking that everything the new version needs is here...")
        code, out = run([sys.executable, str(ROOT / "setup.py"), "--skip-claude", "--skip-skill"], timeout=3600)
        print(out.strip().splitlines()[-1] if out.strip() else "", flush=True)
        if any(f.startswith("app/") for f in changed) and shutil.which("swiftc"):
            run(["/bin/zsh", str(ROOT / "app" / "make-app.sh")], timeout=600)
        retire_old_name()
        if check_skill()[0]:  # only if it points to this copy
            fix_skill()  # the note that teaches Claude about the editor may have changed too
    try:
        ver = json.loads((ROOT / "version.json").read_text()).get("version")
    except (OSError, ValueError):
        ver = None
    mine = my_changes_note()
    if mine:
        say(f"YOUR CHANGES: {len(mine)} change(s) of your own are listed in my-changes.md: " + "; ".join(mine))
        say("    Claude: check each one still works, and put back any the update dropped (SETUP.md, Updating).")
    say(f"UPDATED{' to version ' + ver if ver else ''}: Quit the Director app and open it again to use the new version.")
    return 0


# ---------- the order things happen in ----------

def steps(a):
    s = [
        ("mac", "This Mac", check_mac, None),
        ("ffmpeg", "Video tools (ffmpeg)", check_ffmpeg, "tools"),
        ("whisper", "Speech to words (whisper)", check_whisper, "tools"),
        ("render", "Words-on-screen drawer (Playwright)", check_render, "tools"),
        ("model", "Speech-to-words model", check_model, fix_model),
        ("settings", "Settings and My Video Projects folder", check_settings, fix_settings),
    ]
    if not a.skip_music:
        s.append(("music", "Free starter songs", check_music, fix_music))
    s.append(("places", "Town list for maps (GeoNames)", check_places, fix_places))
    if not a.skip_sample:
        s.append(("sample", "Free clips, photos and a sample video", check_sample, fix_sample))
    if not a.skip_listen:
        s.append(("listen", "Song listener (lets Claude hear each song's feel)", check_listen, fix_listen))
    if not a.skip_claude:
        s.append(("claude", "Claude Code (for the Ask Claude button)", check_claude, fix_claude))
    if not a.skip_skill:
        s.append(("skill", "Note that teaches Claude about the editor", check_skill, fix_skill))
    if not a.skip_app:
        s.append(("app", "Director app", lambda: check_app(a.apps_folder), lambda: fix_app(a.apps_folder)))
    return s


def main():
    p = argparse.ArgumentParser(description="Get this Mac ready for Director.")
    p.add_argument("what", nargs="?", default="setup", choices=["setup", "check", "update", "voice", "clean"])
    p.add_argument("--apps-folder", help="where the Mac app goes (normally Applications)")
    p.add_argument("--skip-music", action="store_true", help="don't download the free starter songs")
    p.add_argument("--skip-sample", action="store_true", help="don't download the free clips and photos or make the sample video")
    p.add_argument("--skip-claude", action="store_true")
    p.add_argument("--skip-listen", action="store_true", help="don't add the song listener (about 2 GB)")
    p.add_argument("--skip-skill", action="store_true")
    p.add_argument("--skip-app", action="store_true")
    a = p.parse_args()
    if a.what == "update":
        sys.exit(update())
    if a.what == "voice":
        sys.exit(add_voice())
    if a.what == "clean":
        sys.exit(add_clean())
    fixing = a.what == "setup"
    start = time.time()
    say("Director setup" + ("" if fixing else ": checking only, changing nothing"))
    say(f"Editor folder: {ROOT}")
    say()

    results = {}
    plan = steps(a)
    for key, label, check, _ in plan:
        ok, note = check()
        results[key] = {"ok": ok, "note": note, "label": label}
        say(f"{'✓' if ok else '✗'} {label}: {note}")
        if key == "mac" and not ok:
            fixing = False  # nothing else can work

    if fixing:
        need = [k for k, v in results.items() if not v["ok"]]
        if need:
            say()
            say("Setting up what's missing...")
        retire_old_name()
        if any(k in need for k in ("ffmpeg", "whisper", "render")):
            try:
                fix_tools(need)
            except Exception as e:  # noqa: BLE001  (say it plainly and keep going with the rest)
                say(f"    Problem: {e}")
        for key, label, check, fix in plan:
            if key not in need:
                continue
            if callable(fix):
                say(f"  {label}...")
                try:
                    fix()
                except Exception as e:  # noqa: BLE001
                    say(f"    Problem: {e}")
            ok, note = check()
            results[key].update(ok=ok, note=note)
            say(f"{'✓' if ok else '✗'} {label}: {note}")

    TOOLS.mkdir(exist_ok=True)
    STATUS.write_text(json.dumps({"when": time.strftime("%Y-%m-%d %H:%M"), "items": results}, indent=2) + "\n")
    say()
    OPTIONAL = {"listen", "places", "sample"}  # nice to have: the editor works without it (Claude picks songs by name and folder)
    for k in OPTIONAL:
        if k in results and not results[k]["ok"]:
            say(f"NOTE: {results[k]['label']}: {results[k]['note']}. Everything else works without it.")
    left = [v for k, v in results.items() if not v["ok"] and k not in OPTIONAL]
    if not left:
        say(f"ALL SET ({int(time.time() - start)} s). Open the Director app, or go to http://localhost:4849")
    else:
        for v in left:
            say(f"NEEDS ATTENTION: {v['label']}: {v['note']}")
        if not fixing and a.what == "check":
            say("Run  python3 setup.py  to set up what's missing.")
    sys.exit(0 if not left else 1)


if __name__ == "__main__":
    main()
