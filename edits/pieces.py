"""Director Mode 2.0 pieces: the words and pictures on the Words and Over rows (format-2.0, decided in Stage 0).

A 2.0 video file keeps one "pieces" list. Each piece remembers the main-row item it starts on ("at") and how far
into it ("off"), so it moves when that item moves or is trimmed. "start" (seconds from the start of the video) is
only used when "at" is gone.

- to_v2(proj, starts): turns a 1.x video (words in items[].texts, pictures in items[].overlays) into pieces.
  The editor's helper (editor/server.py) does this every time it hands a video to the editor, and the video
  maker (edits/render.py) does it before making the video, so there's one way of doing things. Words or
  pictures Claude writes the old way get turned into pieces the same way.
- lower(proj, starts): the other way, for the video maker: puts each piece back on the item it plays over,
  in the shape render.py already draws. Kinds from the 2.0 drawing engine go on as {"type": "engine", "fx": piece}.

starts: {item id: seconds from the start of the video} (from render.layout). Only used to put pieces that
overlap in time on separate rows (Words 2, Over 2...).
"""
import pathlib
import re

PHOTO = (".heic", ".jpg", ".jpeg", ".png")
TEXT_KEYS = ("a", "b", "c")
OVER_KEYS = ("src", "in", "motion", "live", "color", "fit", "focus")


def row_kind(row):
    """'words2' -> 'words', 'over' -> 'over'."""
    return row.rstrip("0123456789")


def _free_row(kind, a, b, taken, rows):
    """The first row of this kind with nothing between a and b (adds Words 2, Words 3... when needed)."""
    n = 1
    while True:
        row = kind if n == 1 else f"{kind}{n}"
        if all(not (a < e - 1e-3 and s < b - 1e-3) for s, e in taken.get(row, [])):
            taken.setdefault(row, []).append((a, b))
            if n > 1 and row not in rows:
                rows.append(row)
            return row
        n += 1


def to_v2(proj, starts=None):
    """Turn items[].texts and items[].overlays into pieces. Returns True if anything changed."""
    starts = starts or {}
    items = proj.get("items") or []
    pieces = proj.setdefault("pieces", [])
    rows = proj.setdefault("rows", [])
    ids = {p.get("id") for p in pieces}
    n = 1

    def new_id():
        nonlocal n
        while f"g{n}" in ids:
            n += 1
        ids.add(f"g{n}")
        return f"g{n}"

    taken = {}
    for p in pieces:  # what's already on each row
        s = float(p.get("start", starts.get(p.get("at"), 0) + float(p.get("off", 0))))
        taken.setdefault(p.get("row", "words"), []).append((s, s + float(p.get("len", 0))))
    changed = proj.get("format") != 2
    for it in items:
        base = float(starts.get(it.get("id"), 0))
        for tx in it.pop("texts", None) or []:
            off, ln = tx.get("start", 0), tx.get("len", 3)  # numbers kept exactly as written
            p = {"id": new_id(), "what": tx.get("type", "caption"), "row": _free_row("words", base + off, base + off + ln, taken, rows),
                 "at": it["id"], "off": off, "len": ln, "start": round(base + off, 3),
                 "set": {k: tx[k] for k in TEXT_KEYS if k in tx}}
            for k in ("pos", "by"):
                if k in tx:
                    p[k] = tx[k]
            pieces.append(p)
            changed = True
        for ov in it.pop("overlays", None) or []:
            off, ln = ov.get("start", 0), ov.get("len", 3)
            what = "photo" if str(ov.get("src", "")).lower().endswith(PHOTO) else "video"
            p = {"id": new_id(), "what": what, "row": _free_row("over", base + off, base + off + ln, taken, rows),
                 "at": it["id"], "off": off, "len": ln, "start": round(base + off, 3)}
            for k in OVER_KEYS + ("by",):
                if k in ov:
                    p[k] = ov[k]
            pieces.append(p)
            changed = True
    proj["format"] = 2
    return changed


def place(p, items, starts):
    """Seconds from the start of the video where a piece starts, and the item it now rides on."""
    by_id = {it["id"]: it for it in items}
    if p.get("at") in by_id:
        return starts.get(p["at"], 0) + float(p.get("off", 0)), by_id[p["at"]]
    t = float(p.get("start", 0))  # its item is gone: it stays where it was and latches onto what's there now
    under = items[0] if items else None
    for it in items:
        if starts.get(it["id"], 0) <= t + 1e-6:
            under = it
    return t, under


def row_order(row):
    """Lower rows are drawn first: Over, Over 2..., then Words, Words 2..."""
    kind, num = row_kind(row), row[len(row_kind(row)):]
    return (0 if kind == "over" else 1, int(num or 1))


# Pieces the 1.x code draws: the plain words (caption, banner, title, next), the animated titles in editor/titles.js,
# and photos and videos on top. Every other kind is drawn by the 2.0 drawing engine (editor/engine.js, render.fx_piece).
FX_TYPE = "engine"
_ROOT = pathlib.Path(__file__).resolve().parent.parent
OLD_KINDS = {"caption", "banner", "title", "next", "photo", "video"} | set(re.findall(r"STYLES\.(\w+)\s*=", (_ROOT / "editor" / "titles.js").read_text()))


def is_fx(p):
    return bool(p.get("what")) and p["what"] not in OLD_KINDS


def lower(proj, starts):
    """Put pieces back on items as texts and overlays (start = seconds into that item), for render.py."""
    items = proj.get("items") or []
    for it in items:
        it.setdefault("texts", [])
        it.setdefault("overlays", [])
    for p in sorted(proj.get("pieces") or [], key=lambda p: row_order(p.get("row", "words"))):
        if p.get("what") == "sound":  # sound effects are mixed into the sound (render.sounds_track), not drawn
            continue
        t, it = place(p, items, starts)
        if it is None:
            continue
        # on its own item, "off" as written: same numbers as a 1.x file, so the video maker reuses parts it already made
        rel = p.get("off", 0) if p.get("at") == it["id"] else round(t - starts.get(it["id"], 0), 3)
        row = p.get("row", "words")
        z = {"_z": row_order(row)[1] - 1} if row_order(row)[1] > 1 else {}  # Words 2 draws over Words, wherever each starts
        if is_fx(p):  # 2.0 drawing engine (editor/engine.js): drawn by render.fx_piece
            fx = {k: p[k] for k in ("what", "len", "set", "pos", "moves") if k in p}
            entry = {"type": FX_TYPE, "fx": fx, "start": rel, "len": p.get("len", 3), **z}
            it["texts" if row_kind(row) == "words" else "overlays"].append(entry)
        elif row_kind(row) == "words":
            tx = {"type": p.get("what", "caption"), "start": rel, "len": p.get("len", 3), **(p.get("set") or {}), **z}
            for k in ("pos", "by"):
                if k in p:
                    tx[k] = p[k]
            it["texts"].append(tx)
        elif row_kind(row) == "over":
            ov = {k: p[k] for k in OVER_KEYS + ("by",) if k in p}
            ov.update(start=rel, len=p.get("len", 3), **z)
            it["overlays"].append(ov)


# Where each item starts (seconds), the same rule as render.layout() and the editor's layout(): whole frames,
# and transitions that mix two pictures overlap them. tests/pieces_test.py checks the three agree.
FPS = 30
OVERLAP = ("crossfade", "white", "slideleft", "slideright", "slideup", "slidedown", "smoothup", "smoothdown", "wipe", "wiperight", "wipeup", "wipedown", "smoothleft", "smoothright", "whip", "zoom", "circle")


def starts_of(items):
    frames = lambda it: max(1, round(((it["out"] - it["in"]) if it.get("kind") == "clip" else it.get("dur", 3)) * FPS)) / FPS
    out, t = {}, 0.0
    for i, it in enumerate(items):
        out[it.get("id")] = t
        d = frames(it)
        x = min(it.get("trans_len", 0.5), d / 2, frames(items[i + 1]) / 2) if it.get("transition") in OVERLAP and i < len(items) - 1 else 0.0
        t += d - x
    return out


def convert_file(f, keep_dir=None):
    """Read a video file and give back (its 2.0 shape, whether anything had to be turned into pieces).
    The caller saves it. The first time a 1.x video is turned into 2.0, a copy of the old file is kept in .project/history."""
    import json
    text = f.read_text()
    proj = json.loads(text)
    was = proj.get("format")
    changed = to_v2(proj, starts_of(proj.get("items") or []))
    if was != 2 and keep_dir is not None:
        keep_dir.mkdir(parents=True, exist_ok=True)
        old = keep_dir / f"{f.stem}_before-2.0.json"
        if not old.exists():
            old.write_text(text)
    return proj, changed
