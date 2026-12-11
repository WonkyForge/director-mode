"""Checks for 2.0 pieces (edits/pieces.py): run  python3 tests/pieces_test.py
- turning a 1.x video into pieces and back gives the same words and pictures at the same times
- pieces.starts_of() puts items where render.layout() does"""
import copy, json, pathlib, sys
APP = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP / "edits"))
import pieces as PC

def check(proj):
    items = proj["items"]
    st = PC.starts_of(items)
    before = sorted((round(st[it["id"]] + tx["start"], 3), tx["len"], tx.get("type"), tx.get("a")) for it in items for tx in it.get("texts", []))
    beforeo = sorted((round(st[it["id"]] + o["start"], 3), o["len"], o["src"]) for it in items for o in it.get("overlays", []))
    p = copy.deepcopy(proj)
    PC.to_v2(p, st)
    assert p["format"] == 2 and all("texts" not in it and "overlays" not in it for it in p["items"])
    PC.lower(p, st)
    after = sorted((round(st[it["id"]] + tx["start"], 3), tx["len"], tx.get("type"), tx.get("a")) for it in p["items"] for tx in it["texts"])
    aftero = sorted((round(st[it["id"]] + o["start"], 3), o["len"], o["src"]) for it in p["items"] for o in it["overlays"])
    assert before == after, (before, after)
    assert beforeo == aftero, (beforeo, aftero)
    again = copy.deepcopy(p); PC.to_v2(again, st)
    return len(p["pieces"]), p["rows"]

def layout_matches(items):
    import render  # the video maker's own layout
    its = copy.deepcopy(items); render.layout(its)
    st = PC.starts_of(items)
    assert all(abs(st[it["id"]] - it["_start"]) < 1e-6 for it in its)

sample = {"items": [
    {"id": "i1", "kind": "photo", "src": "a.jpg", "dur": 3, "transition": "crossfade", "trans_len": 0.5,
     "texts": [{"type": "title", "a": "A", "b": "B", "c": "C", "start": 0.4, "len": 4}, {"type": "caption", "a": "over", "start": 1, "len": 2}],
     "overlays": [{"src": "b.jpg", "start": 1, "len": 1.5}]},
    {"id": "i2", "kind": "clip", "src": "c.mov", "in": 1, "out": 5.5, "transition": "cut",
     "texts": [{"type": "caption", "a": "two", "start": 0, "len": 2}], "overlays": [{"src": "d.mov", "in": 2, "start": 0.5, "len": 2}]}]}
n, rows = check(sample)
assert rows == ["words2", "words3"], rows  # the title and both captions overlap in time: three Words rows
print("sample ok:", n, "pieces, extra rows", rows)
for f in sys.argv[1:]:
    proj = json.loads(pathlib.Path(f).read_text())
    if proj.get("format") == 2:
        print("skip (already 2.0):", f); continue
    print(f, "ok:", *check(proj))
    try:
        layout_matches(proj["items"]); print("  layout matches render.py")
    except ImportError as e:
        print("  (render.py not loaded here:", e, ")")
print("all good")
