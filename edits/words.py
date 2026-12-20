"""The time of every word said in a video, for captions that follow the voice (2.0 Stage 5).

Kept in .project/transcripts/<video>.words.json as [[word, from, to], ...] in seconds into the video file.
Made the first time it's asked for (a few seconds per minute of talking), all on this Mac.

  python3 edits/words.py <file>                         the words and times in one video file
  python3 edits/words.py captions <video> <item id|all> [style]
        adds captions that follow the voice to a video in the project that's open: on one clip, or on every clip
        with talking. style: capbox (the usual), capkaraoke, capsteady, capbouncy, cappop, caphl, cappill, capemoji.
"""
import json, pathlib, re, subprocess, sys, tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import paths, tools  # noqa: E402

STYLES = ("capbox", "capkaraoke", "capsteady", "capbouncy", "cappop", "caphl", "cappill", "capemoji")


def from_whisper(js):
    """Whisper's full JSON gives pieces of words with times; join them into whole words (a piece that starts
    with a space starts a new word, and punctuation sticks to the word before it)."""
    out = []
    for seg in js.get("transcription", []):
        for t in seg.get("tokens", []):
            tx = t.get("text", "")
            if not tx or tx.startswith("[_"):
                continue
            a, b = t["offsets"]["from"] / 1000, t["offsets"]["to"] / 1000
            if tx.startswith(" ") or not out:
                if tx.strip():
                    out.append([tx.strip(), a, b])
            else:
                out[-1][0] += tx
                if tx.strip() and not re.fullmatch(r"[.,?!;:\"]+", tx.strip()):
                    out[-1][2] = b  # the rest of a word moves its end; a period after it doesn't
    # whisper sometimes stretches a last word over a long quiet: keep words to a sensible length
    for w in out:
        w[2] = round(min(w[2], w[1] + max(0.25, 0.09 * len(w[0]) + 0.2)), 3)
        w[1] = round(w[1], 3)
    return out


def get(p, src):
    """[[word, from, to], ...] for one video file in project p ([] if nothing is said or it can't be heard)."""
    if not src or "/" in src or src.startswith("."):
        return []
    f = p.transcripts / (src + ".words.json")
    if f.exists():
        return json.loads(f.read_text())
    media = p.media / src
    model = tools.whisper_model()
    if not media.exists() or not model:
        return []
    p.transcripts.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as d:
        wav = pathlib.Path(d) / "a.wav"
        if subprocess.run([tools.ffmpeg(), "-v", "quiet", "-y", "-i", str(media), "-vn", "-ac", "1", "-ar", "16000", str(wav)]).returncode:
            words = []
        else:
            subprocess.run([tools.whisper(), "-m", str(model), "-f", str(wav), "-ojf", "-of", str(pathlib.Path(d) / "t"), "-np"],
                           capture_output=True)
            j = pathlib.Path(d) / "t.json"
            words = from_whisper(json.loads(j.read_text(errors="replace"))) if j.exists() else []
    f.write_text(json.dumps(words))
    return words


def for_clip(p, it, pad=0.1):
    """The words said in a main-row clip, timed from the clip's start: (start, [[word, from, to], ...]) where start is
    how far into the clip the first word comes (a little early), and the times count from there."""
    ws = [w for w in get(p, it["src"]) if w[1] >= it.get("in", 0) - 0.05 and w[1] < it.get("out", 1e9)]
    if not ws:
        return None, []
    st = max(0.0, ws[0][1] - it.get("in", 0) - pad)
    z = it.get("in", 0) + st
    return round(st, 2), [[w[0], round(w[1] - z, 3), round(min(w[2], it.get("out", 1e9)) - z, 3)] for w in ws]


def add_captions(p, name, which, style="capbox"):
    f = p.videos / f"{name}.json"
    v = json.loads(f.read_text())
    items = v.get("items", [])
    todo = [it for it in items if it.get("kind") == "clip" and (which == "all" or it["id"] == which)]
    pcs = v.setdefault("pieces", [])
    ids = {x.get("id") for x in pcs}
    n, made = 1, []
    for it in todo:
        st, ws = for_clip(p, it)
        if not ws:
            continue
        while f"c{n}" in ids:
            n += 1
        ids.add(f"c{n}")
        dur = it.get("out", 0) - it.get("in", 0)
        ln = round(min(dur - st, ws[-1][2] + 0.6), 2)
        pcs.append({"id": f"c{n}", "what": style, "row": "words", "at": it["id"], "off": st, "len": ln,
                    "set": {"a": " ".join(w[0] for w in ws), "w": ws}, "by": "claude"})
        made.append(f'{it["id"]} ({it["src"]}): "{" ".join(w[0] for w in ws)[:60]}"')
    f.write_text(json.dumps(v, indent=1))
    return made


if __name__ == "__main__":
    a = sys.argv[1:]
    p = paths.current() if a[:1] != ["--from-json"] else None
    if a[:1] == ["--from-json"] and len(a) == 3:  # transcribe.sh: whisper's full JSON to a words file
        pathlib.Path(a[2]).write_text(json.dumps(from_whisper(json.loads(pathlib.Path(a[1]).read_text(errors="replace")))))
    elif a[:1] == ["captions"] and len(a) >= 3:
        style = a[3] if len(a) > 3 else "capbox"
        if style not in STYLES:
            raise SystemExit("style is one of: " + ", ".join(STYLES))
        made = add_captions(p, a[1], a[2], style)
        print("\n".join(made) if made else "No talking found in those clips.")
        print("Note: if words on the Words row overlap these captions, move one of them to Words 2.")
    elif a:
        for w in get(p, a[0]):
            print(f"{w[1]:7.2f} {w[2]:7.2f}  {w[0]}")
    else:
        print(__doc__)
