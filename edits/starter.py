"""The starter pack (2.0 Stage 7): what setup.py downloads so a new person can start right away.

- The town list for maps, built from GeoNames' own file (editor/maps/places.txt; CC BY 4.0, credit "Place data from GeoNames").
- 6 free clips and 6 free photos from Pexels, and a sample video made from them, "Our year (sample)", in My Video Projects.
  Pexels' license doesn't allow handing out unchanged copies, so each Mac downloads them from Pexels itself.
The 12 free starter songs are in setup.py. Who made what: editor/credits.html.
"""
import json, pathlib, zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
PLACES = ROOT / "editor" / "maps" / "places.txt"
PLACES_URL = "https://download.geonames.org/export/dump/cities5000.zip"

SAMPLE_TITLE = "Our year (sample)"
# (file name, Pexels id, link to the file, fingerprint or None). Clips are fixed files; photos are resized by Pexels'
# image server, so their bytes can change and they get no fingerprint.
_V = "https://videos.pexels.com/video-files/{0}/{0}-hd_1280_720_{1}fps.mp4"
_P = "https://images.pexels.com/photos/{0}/pexels-photo-{0}.jpeg?auto=compress&cs=tinysrgb&w=1600"
CLIPS = [
    ("beach-walk.mp4", 8620353, _V.format(8620353, 25), "26ae95e22f7e5cc608dde265b8ae3d121417d93f5ae7710e08debd9742ba693e"),
    ("sand-castle.mp4", 8622070, _V.format(8622070, 25), "b83c7d89033dd47d820925df6b3f8b0785fc1f385a5683546d65f76303681940"),
    ("park-bubbles.mp4", 6300728, _V.format(6300728, 25), "cf12cc9946c5891b7427b54de740a96d803ac59b111e9ea453bd12f0578826e8"),
    ("dogs-running.mp4", 12363705, _V.format(12363705, 24), "d43345f95e59abbcaca1a7520523e0f0dc24df6e9c4e9c19b0c8e1331aba1b16"),
    ("birthday-candles.mp4", 7600586, _V.format(7600586, 25), "77cc93b68580a7fc078da37e328e469e0cbdf7e3e806175dd7e14e1d06544970"),
    ("tree-ornaments.mp4", 5895291, _V.format(5895291, 30), "ed7fa0a4f25727b21da70ebbe615c0e3876376df72c7ac3fff7e73fe4538fe07"),
]
PHOTOS = [(f"{n}.jpg", i, _P.format(i), None) for n, i in (
    ("sunset-beach", 36090195), ("christmas-ornaments", 714899), ("birthday-cake", 7330772),
    ("golden-retriever", 11106504), ("autumn-leaves", 5888505), ("family-park", 6300857))]
PACK = CLIPS + PHOTOS


def build_places(zip_path, out=PLACES):
    """GeoNames cities5000 -> name|ascii name|lat|lon|country|state code|people, biggest first (what edits/places.py reads)."""
    rows = []
    with zipfile.ZipFile(zip_path) as z, z.open("cities5000.txt") as f:
        for line in f:
            c = line.decode("utf-8").rstrip("\n").split("\t")
            if len(c) < 15:
                continue
            people = int(c[14] or 0)
            rows.append((people, f"{c[1]}|{'' if c[2] == c[1] else c[2]}|{float(c[4]):.3f}|{float(c[5]):.3f}|{c[8]}|{c[10]}|{people}"))
    if len(rows) < 10000:
        raise RuntimeError("The town list came back too short. Try again later.")
    rows.sort(key=lambda r: -r[0])
    head = "# Places with 5,000+ people, from GeoNames (geonames.org), CC BY 4.0. name|ascii name|lat|lon|country|state code|people"
    part = out.with_name(out.name + ".part")
    part.write_text(head + "\n" + "\n".join(r[1] for r in rows) + "\n", encoding="utf-8")
    part.replace(out)
    return len(rows)


def _move(x=0.06):
    return {"start": {"x": 0, "y": 0, "w": 1}, "end": {"x": x, "y": x, "w": 1 - 2 * x}}


def sample_video():
    """About 30 seconds made only from the starter pack, showing a bit of everything: a title, a map, a number badge,
    a circle, a big word, snow, sounds, transitions and music."""
    C = lambda i, src, a, b, **o: {"id": i, "kind": "clip", "src": src, "in": a, "out": b, "volume": 0.5, "music": 1,
                                   "transition": "cut", "trans_len": 0.5, "fade_in": 0, "fade_out": 0, "by": "claude", **o}
    P = lambda i, src, dur, **o: {"id": i, "kind": "photo", "src": src, "dur": dur, "motion": _move(), "transition": "cut",
                                  "trans_len": 0.5, "fade_in": 0, "fade_out": 0, "by": "claude", **o}
    items = [
        P("i1", "sunset-beach.jpg", 3.6, fade_in=0.9, transition="black", trans_len=0.8),
        C("i2", "beach-walk.mp4", 1, 4.8),
        C("i3", "sand-castle.mp4", 2, 5.4),
        C("i4", "park-bubbles.mp4", 1, 4.6, transition="whip", trans_len=0.5),
        P("i5", "autumn-leaves.jpg", 3.2, moves=[{"what": "slide", "when": "in", "len": 0.7, "dir": "right"}]),
        P("i6", "golden-retriever.jpg", 3.4, motion=_move(0.03), transition="slideleft", trans_len=0.6),
        C("i7", "birthday-candles.mp4", 2, 5.8),
        C("i8", "tree-ornaments.mp4", 4, 8.2, transition="black", trans_len=0.7),
        P("i9", "christmas-ornaments.jpg", 4.0, fade_out=1.0),
    ]
    g = lambda i, what, row, at, off, ln, s=None, **o: {"id": i, "what": what, "row": row, "at": at, "off": off, "len": ln,
                                                       **({"set": s} if s is not None else {}), "by": "claude", **o}
    pieces = [
        g("g1", "title", "words", "i1", 0.4, 3.0, {"a": "A LOOK BACK AT", "b": "OUR YEAR", "c": "made with Director Mode"},
          moves=[{"what": "pop", "when": "in", "len": 0.6}, {"what": "fadeout", "when": "out", "len": 0.4}]),
        g("g2", "location", "words", "i2", 0.3, 6.4, {"a": "Gulf Shores"}),
        g("g3", "maproute", "over", "i2", 0.2, 3.4, {"from": "Atlanta", "to": "Gulf Shores, AL", "fromLL": [-84.388, 33.749],
                                                     "toLL": [-87.701, 30.246], "color": "#e33333"},
          pos={"x": 0.74, "y": 0.34, "size": 0.8}),
        g("g4", "badge", "over", "i3", 0.5, 2.6, {"a": "1"}, pos={"x": 0.84, "y": 0.2}),
        g("g5", "datestamp", "words", "i5", 0.3, 2.6, {"a": "OCT 12"}),
        g("g6", "circle", "over", "i6", 0.3, 2.8, {"color": "#FFD23F", "shape": "hand"}, pos={"x": 0.52, "y": 0.4},
          moves=[{"what": "pulse", "when": "all", "amt": 0.4}, {"what": "fadeout", "when": "out", "len": 0.4}]),
        g("g7", "bigword", "words", "i7", 0.5, 3.0, {"a": "HAPPY 8TH!"}),
        g("g8", "snow", "over", "i8", 0, 8.2, {}),
        g("g9", "endscreen", "words", "i9", 0.6, 3.4, {"a": "Merry Christmas!", "b": "Love, the family"},
          moves=[{"what": "fade", "when": "in", "len": 0.6}]),
        {"id": "g10", "what": "sound", "sound": "pop.mp3", "row": "sfx", "at": "i1", "off": 0.37, "len": 0.46, "in": 0, "vol": 0.8, "by": "claude"},
        {"id": "g11", "what": "sound", "sound": "whoosh-fast.mp3", "row": "sfx", "at": "i4", "off": 2.9, "len": 1.3, "in": 0, "vol": 0.7, "by": "claude"},
    ]
    total = sum(i.get("dur") or i["out"] - i["in"] for i in items)
    return {
        "name": "video1", "title": "Our year", "version": 1, "notes": "",
        "brief": {"for": "A sample to show what Director Mode can do", "who": "Anyone trying the editor", "length": "About 30 seconds",
                  "feel": "Happy and warm", "examples": [],
                  "more": "Made only from the free starter clips, photos and songs. Change anything, or ask Claude to."},
        "music": {"volume": 0.85, "duck": True, "under": 0.3, "clips": [
            {"id": "m1", "song": "Free Starter Songs/Upbeat/Sweet Sun.m4a", "start": 0, "in": 0, "len": round(total, 2), "row": 0,
             "vol": 1, "fin": 0, "fout": 2}]},
        "format": 2, "rows": [], "items": items, "pieces": pieces,
    }


def write_sample(project_root):
    f = pathlib.Path(project_root) / "Videos" / "video1.json"
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(sample_video(), indent=2) + "\n")
    return f


if __name__ == "__main__":
    print(json.dumps(sample_video(), indent=2))
