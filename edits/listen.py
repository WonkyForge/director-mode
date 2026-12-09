"""Song notes: a written description of each song, so Claude can "hear" it.

  python3 edits/listen.py list                 one line per song already listened to (fast; read this to pick songs)
  python3 edits/listen.py all                  listen to every song in the music folder that's new or changed
  python3 edits/listen.py "Calm/Sincere Love.m4a" [more songs]   full notes for these songs (listens first if needed)
  python3 edits/listen.py picture "<song>"     a picture of the sound (loud and quiet parts over time) to Read
  python3 edits/listen.py prepare              get the listening model ready (setup.py runs this)

For each song it writes down:
- the feel and the instruments it sounds like, and the kind of music (from a free AI model, CLAP, that scores
  how well a piece of sound matches words like "calm and peaceful" or "acoustic guitar")
- the speed (beats a minute) and every beat time, so cuts can land on the beat
- the flow: where it's quiet, where it builds, the big moment, and how it ends
- whether someone is singing, and roughly what they sing (speech-to-words is rough on singing)

Songs are named the way edit files name them: their path inside the music folder.
Notes are kept in <projects folder>/.song-notes/ and only redone when a song file changes.
All of this runs on this Mac. Nothing is uploaded.
"""
import json, os, pathlib, subprocess, sys, tempfile, time

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import tools  # noqa: E402

# The listening parts live in their own small Python inside .tools (setup.py makes it). Switch to it if needed.
LP = tools.listen_python()
if __name__ == "__main__" and LP and pathlib.Path(sys.executable).resolve() != pathlib.Path(LP).resolve() and not os.environ.get("AVE_LISTEN_CHILD"):
    os.environ["AVE_LISTEN_CHILD"] = "1"
    os.execv(LP, [LP, __file__] + sys.argv[1:])

import settings as S  # noqa: E402

SONG_TYPES = {".mp3", ".m4a", ".wav", ".aif", ".aiff", ".caf", ".flac", ".aac"}
NOTES_DIR = S.PROJECTS / ".song-notes"
NOTES_FILE = NOTES_DIR / "notes.json"
VERSION = 2  # bump when the notes change shape, so every song is listened to again
os.environ.setdefault("HF_HOME", str(tools.TOOLS / "hf"))  # where the model is kept (inside the editor folder)
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
MODEL_ID = "laion/clap-htsat-unfused"

MOODS = ["happy", "upbeat and fun", "calm and peaceful", "sad", "heartfelt and emotional", "hopeful and uplifting",
         "epic and cinematic", "dramatic and tense", "playful", "romantic", "energetic", "dreamy", "nostalgic",
         "quirky and funny", "relaxed and chill"]
INSTRUMENTS = ["acoustic guitar", "electric guitar", "piano", "strings", "drums", "synthesizer", "ukulele",
               "bass guitar", "brass", "whistling", "choir", "a singer", "bells", "hand claps", "flute"]
KINDS = ["pop", "rock", "folk", "lo-fi hip hop", "electronic dance", "classical", "orchestral film score", "jazz",
         "country", "children's", "ambient", "corporate background", "indie", "hip hop", "gospel"]


def say(*a):
    print(*a, flush=True)


def clock(t):
    t = max(0, int(round(t)))
    return f"{t // 60}:{t % 60:02d}"


def songs():
    out = []
    for f in sorted(S.MUSIC.rglob("*")):
        if f.suffix.lower() in SONG_TYPES and f.is_file() and not any(p.startswith(".") for p in f.relative_to(S.MUSIC).parts):
            out.append(f)
    return out


def find(name):
    f = (S.MUSIC / name).resolve()
    if f.exists():
        return f
    hits = [s for s in songs() if name.lower() in str(s.relative_to(S.MUSIC)).lower()]
    if len(hits) > 1 and len({h.stat().st_size for h in hits}) == 1:
        return hits[0]  # the same song in two folders
    if len(hits) > 1:
        say(f"\"{name}\" matches {len(hits)} songs; use the full name:\n  " + "\n  ".join(str(h.relative_to(S.MUSIC)) for h in hits[:10]))
    return hits[0] if len(hits) == 1 else None


def key(f):
    st = f.stat()
    return f"{st.st_size}-{int(st.st_mtime)}-{VERSION}"


def load_notes():
    try:
        return json.loads(NOTES_FILE.read_text())
    except (OSError, ValueError):
        return {}


def save_notes(n):
    NOTES_DIR.mkdir(parents=True, exist_ok=True)
    tmp = NOTES_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(n, ensure_ascii=False))
    tmp.replace(NOTES_FILE)


def decode(f, rate):
    import numpy as np
    r = subprocess.run([tools.ffmpeg(), "-v", "error", "-i", str(f), "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"],
                       capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode(errors="ignore")[-300:] or "couldn't read the song")
    return np.frombuffer(r.stdout, dtype=np.float32).copy()


# ---------- the AI part: how well the sound matches words ----------

_clap = {}


def vec(out):
    """Newer versions of the model library wrap the numbers; take them out."""
    t = out if hasattr(out, "norm") else getattr(out, "pooler_output", None)
    if t is None:
        t = out[0]
    return t / t.norm(dim=-1, keepdim=True)


def clap():
    if not _clap:
        import torch
        from transformers import ClapModel, ClapProcessor
        torch.set_num_threads(max(1, (os.cpu_count() or 4) - 1))
        model = ClapModel.from_pretrained(MODEL_ID, use_safetensors=True).eval()
        proc = ClapProcessor.from_pretrained(MODEL_ID)
        groups = {}
        with torch.no_grad():
            for name, labels, pattern in (("mood", MOODS, "{} music"), ("instruments", INSTRUMENTS, "music with {}"),
                                          ("kind", KINDS, "{} music"),
                                          ("voice", ["instrumental music with no singing", "a song with a person singing"], "{}")):
                t = proc(text=[pattern.format(l) for l in labels], return_tensors="pt", padding=True)
                groups[name] = (labels, vec(model.get_text_features(**t)))
        _clap.update(model=model, proc=proc, groups=groups, scale=float(model.logit_scale_a.exp().detach()))
    return _clap


def feel(audio48):
    """Scores for 10-second windows across the song, plus the whole song."""
    import numpy as np, torch
    c = clap()
    win, step = 48000 * 10, 48000 * 10
    starts = list(range(0, max(1, len(audio48) - win // 2), step)) or [0]
    if len(starts) > 36:  # long songs: spread 36 windows across it
        starts = [int(x) for x in np.linspace(0, len(audio48) - win, 36)]
    pieces = [audio48[s:s + win] for s in starts]
    embs = []
    with torch.no_grad():
        for i in range(0, len(pieces), 8):
            a = c["proc"](audio=[p for p in pieces[i:i + 8]], sampling_rate=48000, return_tensors="pt")
            embs.append(vec(c["model"].get_audio_features(**a)))
    E = torch.cat(embs)
    whole = E.mean(0, keepdim=True)
    whole = whole / whole.norm(dim=-1, keepdim=True)
    out = {"windows": [], "whole": {}}
    for name, (labels, T) in c["groups"].items():
        p = (c["scale"] * whole @ T.T).softmax(-1)[0].tolist()
        out["whole"][name] = sorted(zip(labels, [round(x, 3) for x in p]), key=lambda x: -x[1])
    labels, T = c["groups"]["mood"]
    P = (c["scale"] * E @ T.T).softmax(-1)
    for s, row in zip(starts, P.tolist()):
        best = max(range(len(labels)), key=lambda i: row[i])
        out["windows"].append({"t": round(s / 48000, 1), "mood": labels[best], "p": round(row[best], 2)})
    return out


# ---------- the plain sound part: speed, beats, loud and quiet ----------

def shape(y, sr):
    import numpy as np, librosa
    dur = len(y) / sr
    tempo, beats = librosa.beat.beat_track(y=y, sr=sr, units="time")
    tempo = float(np.atleast_1d(tempo)[0])
    hop = int(sr * 0.5)
    rms = librosa.feature.rms(y=y, frame_length=hop * 2, hop_length=hop)[0]
    db = 20 * np.log10(np.maximum(rms, 1e-6))
    k = 8  # smooth over about 4 seconds
    sm = np.convolve(db, np.ones(k) / k, mode="same")
    top = np.percentile(sm, 98)
    rel = sm - top  # 0 = as loud as the song gets
    t = np.arange(len(rel)) * 0.5

    # Most songs are mixed close to one loudness, so each song is measured against its own usual level.
    med = float(np.median(rel))

    def level(v):
        return "full" if v >= med - 2.5 else "softer" if v >= med - 7 else "quiet"
    parts = []
    for ti, v in zip(t, rel):
        lv = level(v)
        if parts and parts[-1]["level"] == lv:
            parts[-1]["end"] = float(ti + 0.5)
        else:
            parts.append({"start": float(ti), "end": float(ti + 0.5), "level": lv})
    shortest = 5
    while len(parts) > 1:  # fold bits shorter than 5 seconds into the part before (or after, at the start)
        i = min(range(len(parts)), key=lambda j: parts[j]["end"] - parts[j]["start"])
        if parts[i]["end"] - parts[i]["start"] >= shortest:
            break
        if i == 0:
            parts[1]["start"] = parts[0]["start"]
        else:
            parts[i - 1]["end"] = parts[i]["end"]
        parts.pop(i)
        j = 1
        while j < len(parts):  # join neighbors that now match
            if parts[j]["level"] == parts[j - 1]["level"]:
                parts[j - 1]["end"] = parts[j]["end"]
                parts.pop(j)
            else:
                j += 1
    merged = parts
    for p in merged:
        p["start"], p["end"] = round(p["start"], 1), round(min(p["end"], dur), 1)
    # the big moment: the biggest rise in loudness over about 8 seconds, landing at full level,
    # not counting the very start (songs often open with a quick swell) or the ending
    big = None
    if len(rel) > 60:
        rise = rel[16:] - rel[:-16]
        ok = [i for i in range(len(rise)) if real_big(t[i + 16], dur) and rel[i + 16] >= med - 2]
        if ok:
            i = max(ok, key=lambda j: rise[j])
            if rise[i] > 5:
                big = round(float(t[i + 16]), 1)
    # how it ends: where it last sounds like its usual self, and what happens after that
    still = np.nonzero(rel >= med - 3)[0]
    fade = dur - float(t[still[-1]] + 0.5) if len(still) else 0
    if fade >= 4:
        ending = f"fades out over the last {int(round(fade))} seconds"
    elif rel[-2:].mean() > med - 8:
        ending = "stops while still going strong (cut off, or a hard ending)"
    else:
        ending = "comes to a quick, clean stop"
    curve = [round(float(x), 1) for x in rel[::2]]  # loudness once a second, for drawing or a closer look
    return {"duration": round(dur, 1), "tempo": round(tempo), "beats": [round(float(b), 2) for b in beats],
            "flow": merged, "big_moment": big, "ending": ending, "loudness": curve}


def words(f, sung):
    if sung < 0.5:
        return ""
    model = tools.whisper_model()
    if not model:
        return ""
    with tempfile.TemporaryDirectory() as d:
        wav = pathlib.Path(d) / "s.wav"
        subprocess.run([tools.ffmpeg(), "-v", "error", "-y", "-i", str(f), "-ac", "1", "-ar", "16000", str(wav)])
        r = subprocess.run([tools.whisper(), "-m", str(model), "-f", str(wav), "-nt", "-np", "-t", "4"],
                           capture_output=True, text=True, timeout=600)
    return clean_words(r.stdout)[:600]


def clean_words(text):
    """Speech-to-words writes "(upbeat music)" or "[MUSIC PLAYING]" when nobody is singing: take those out."""
    import re
    text = re.sub(r"\[[^\]]*\]|\([^)]*\)|♪", " ", text or "")
    return " ".join(text.split())


def sings(n):
    """Singing only if the AI hears a voice and real words come out. Speech-to-words is rough on singing, so when
    the AI is very sure of a voice, one real word is enough; otherwise it takes a few."""
    w = clean_words(n.get("words", ""))
    distinct, v = len(set(w.lower().split())), n.get("singing", 0)
    return (v >= 0.85 and distinct >= 1) or (v >= 0.5 and distinct >= 4)


def listen(f):
    import numpy as np  # noqa: F401
    y = decode(f, 22050)
    if len(y) < 22050:
        raise RuntimeError("too short to listen to")
    s = shape(y, 22050)
    fe = feel(decode(f, 48000))
    sung = dict(fe["whole"]["voice"]).get("a song with a person singing", 0)
    s.update(feel=fe["whole"], feel_over_time=fe["windows"], singing=round(sung, 2), words=words(f, sung))
    return s


# ---------- writing it down ----------

BASELINE_FILE = HERE / "song-baseline.json"  # how an average song scores on each word (so "heartfelt" means more than usual)


def baseline():
    try:
        return json.loads(BASELINE_FILE.read_text())
    except (OSError, ValueError):
        return {}


def standouts(n, group, k, base=None):
    """The words that fit this song more than they fit an average song, best first."""
    base = (base if base is not None else baseline()).get(group, {})
    pairs = n["feel"][group]
    if not base:
        return [l for l, p in pairs[:k]]
    ranked = sorted(pairs, key=lambda lp: -(lp[1] / max(base.get(lp[0], 0.05), 0.02)))
    out = [l for l, p in ranked if p >= 0.04 and p / max(base.get(l, 0.05), 0.02) >= 1.3][:k]
    return out or [ranked[0][0]]


def short(n, base=None):
    """A few words for the Music tab: "calm and peaceful, dreamy · piano"."""
    bits = [", ".join(standouts(n, "mood", 2, base)), standouts(n, "instruments", 1, base)[0]]
    if sings(n):
        bits.append("singing")
    return " · ".join(bits)


def top(pairs, n, floor):
    out = [l for l, p in pairs[:n] if p >= floor]
    return out or [pairs[0][0]]


def real_big(at, dur):
    """A big moment in the first 20 seconds is just the song getting going, and one in the last 10 is the ending."""
    return at is not None and max(20, 0.12 * dur) <= at <= dur - 10


def speed_word(bpm):
    return "slow" if bpm < 85 else "medium" if bpm < 115 else "quick" if bpm < 140 else "fast"


def speed(bpm):
    """Beat counters often count strumming or busy drums twice, so a high number may feel like half."""
    s = f"{speed_word(bpm)} ({bpm} bpm"
    return s + (f", or feels like {round(bpm / 2)})" if bpm >= 125 else ")")


def line(name, n):
    w = n["feel"]
    bits = [name, clock(n["duration"]), ", ".join(standouts(n, "mood", 3)), ", ".join(standouts(n, "instruments", 2)),
            speed(n["tempo"])]
    if real_big(n.get("big_moment"), n["duration"]):
        bits.append(f"big moment {clock(n['big_moment'])}")
    bits.append(n["ending"].split(" (")[0].split(" over")[0])
    bits.append("singing" if sings(n) else "no singing")
    return " · ".join(bits)


def full(name, n):
    w = n["feel"]
    pct = lambda pairs, k: ", ".join(f"{l} {round(p * 100)}%" for l, p in pairs[:k])  # noqa: E731
    out = [f"{name}  ({clock(n['duration'])})",
           f"  Stands out (compared with an average song): {', '.join(standouts(n, 'mood', 3))}; "
           f"{', '.join(standouts(n, 'instruments', 3))}",
           f"  Raw scores: {pct(w['mood'], 3)} | {pct(w['instruments'], 3)}",
           f"  Speed: {speed(n['tempo'])}"
           + (f", first beat at {n['beats'][0]} s" if n["beats"] else ""),
           "  Flow (against this song's own usual loudness):"]
    for p in n["flow"]:
        out.append(f"    {clock(p['start'])}-{clock(p['end'])}  {p['level']}")
    if real_big(n.get("big_moment"), n["duration"]):
        out.append(f"  Big moment: about {clock(n['big_moment'])} (the biggest build lands here)")
    out.append(f"  Ending: {n['ending']}")
    moods, prev, w = [], None, n["feel_over_time"]
    for i, wdw in enumerate(w):  # a change counts only if it lasts 20 seconds (two pieces in a row)
        lasts = i + 1 < len(w) and w[i + 1]["mood"] == wdw["mood"] or i == 0
        if wdw["mood"] != prev and lasts:
            moods.append(f"{clock(wdw['t'])} {wdw['mood']}")
            prev = wdw["mood"]
    out.append("  Feel over time: " + ", ".join(moods))
    if sings(n):
        out.append(f"  Singing (rough words): {clean_words(n['words'])}")
    else:
        out.append("  No singing (instrumental)")
    out.append("  Every beat time is saved in the notes file, for cutting on the beat.")
    return "\n".join(out)


def ensure(files, notes, quiet=False):
    done = 0
    for i, f in enumerate(files, 1):
        name = str(f.relative_to(S.MUSIC))
        k = key(f)
        if notes.get(name, {}).get("key") == k and "error" not in notes[name]:
            continue
        if not quiet:
            say(f"Listening {i}/{len(files)}: {name}")
        t0 = time.time()
        try:
            n = listen(f)
            n["key"] = k
            notes[name] = n
        except Exception as e:  # one bad file shouldn't stop the rest
            notes[name] = {"key": k, "error": str(e)[:300]}
            say(f"  couldn't listen to it: {str(e)[:200]}")
        save_notes(notes)
        done += 1
        if not quiet:
            say(f"  done in {time.time() - t0:.0f} s")
    return done


def picture(f, name):
    out = NOTES_DIR / "pictures" / (name.replace("/", " - ") + ".png")
    out.parent.mkdir(parents=True, exist_ok=True)
    vf = ("[0:a]aformat=channel_layouts=mono,showspectrumpic=s=1600x400:legend=1:color=intensity:scale=log[s];"
          "[0:a]aformat=channel_layouts=mono,showwavespic=s=1600x200:colors=0xF2A93B[w];[s][w]vstack")
    r = subprocess.run([tools.ffmpeg(), "-v", "error", "-y", "-i", str(f), "-filter_complex", vf, "-frames:v", "1", str(out)],
                       capture_output=True, text=True)
    if r.returncode != 0:
        # some ffmpeg builds put the legend on a different size; try plain
        vf2 = "[0:a]aformat=channel_layouts=mono,showspectrumpic=s=1600x400:legend=0[s];[0:a]aformat=channel_layouts=mono,showwavespic=s=1600x200[w];[s][w]vstack"
        subprocess.run([tools.ffmpeg(), "-v", "error", "-y", "-i", str(f), "-filter_complex", vf2, "-frames:v", "1", str(out)])
    say(f"Picture of the sound (top: pitches over time, bright = loud; bottom: loudness): {out}")


def main():
    args = sys.argv[1:] or ["list"]
    cmd = args[0]
    try:
        import librosa, transformers  # noqa: F401
    except ImportError:
        if cmd not in ("list", "picture"):
            say("The song listener isn't set up on this Mac yet. Run: python3 setup.py  (it adds it).")
            sys.exit(1)
    notes = load_notes()
    if cmd == "baseline":  # for whoever maintains the editor: how an average song scores, from all songs listened to
        good = [v for v in notes.values() if "feel" in v]
        avg = {g: {} for g in ("mood", "instruments", "kind")}
        for g in avg:
            for v in good:
                for l, p in v["feel"][g]:
                    avg[g][l] = avg[g].get(l, 0) + p / len(good)
            avg[g] = {l: round(p, 4) for l, p in sorted(avg[g].items(), key=lambda x: -x[1])}
        BASELINE_FILE.write_text(json.dumps({"songs": len(good), **avg}, indent=1) + "\n")
        say(f"Saved the average of {len(good)} songs to {BASELINE_FILE}")
        return
    if cmd == "prepare":
        clap()
        say("The listening model is ready.")
        return
    if cmd == "list":
        have = {str(f.relative_to(S.MUSIC)) for f in songs()}
        rows = [line(k, v) for k, v in sorted(notes.items()) if k in have and "error" not in v]
        missing = len(have) - len(rows)
        say("\n".join(rows) if rows else "No songs listened to yet.")
        if missing:
            say(f"\n{missing} song(s) not listened to yet. Run: python3 \"{HERE / 'listen.py'}\" all")
        return
    if cmd == "all":
        files = songs()
        todo = sum(1 for f in files if notes.get(str(f.relative_to(S.MUSIC)), {}).get("key") != key(f))
        say(f"{len(files)} songs in the music folder, {todo} to listen to (about 20 seconds each).")
        ensure(files, notes)
        say("All songs listened to. See them with: listen.py list")
        return
    if cmd == "picture":
        f = find(" ".join(args[1:]))
        if not f:
            say("Couldn't find that song in the music folder.")
            sys.exit(1)
        picture(f, str(f.relative_to(S.MUSIC)))
        return
    for name in args:
        f = find(name)
        if not f:
            say(f"Couldn't find \"{name}\" in the music folder.")
            continue
        ensure([f], notes, quiet=True)
        n = notes[str(f.relative_to(S.MUSIC))]
        say(full(str(f.relative_to(S.MUSIC)), n) if "error" not in n else f"{name}: couldn't listen to it ({n['error']})")


if __name__ == "__main__":
    main()
