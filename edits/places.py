"""Where a place is on the map, for the Map route, Flight map and Pin drop (2.0 Stage 6).

Places are found in this order (decided 2026-12-10):
  1. the spot Claude saved in the video file (fromLL / toLL, [longitude, latitude]); the editor never asks then.
  2. the built-in town list: every place with 5,000+ people from GeoNames (editor/maps/places.txt, CC BY 4.0).
     "Paris, TX" and "Paris, France" pick the right one; a plain name picks the biggest.
  3. only if both miss, one OpenStreetMap (Nominatim) lookup, at most one a second, saved in the project so it
     never asks twice (.project/places.json).

  python3 edits/places.py "Gulf Shores, AL"      prints the spot and where it came from
"""
import json, pathlib, re, sys, threading, time, unicodedata, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIST_FILE = ROOT / "editor" / "maps" / "places.txt"
US = {"alabama": "AL", "alaska": "AK", "arizona": "AZ", "arkansas": "AR", "california": "CA", "colorado": "CO", "connecticut": "CT",
      "delaware": "DE", "florida": "FL", "georgia": "GA", "hawaii": "HI", "idaho": "ID", "illinois": "IL", "indiana": "IN", "iowa": "IA",
      "kansas": "KS", "kentucky": "KY", "louisiana": "LA", "maine": "ME", "maryland": "MD", "massachusetts": "MA", "michigan": "MI",
      "minnesota": "MN", "mississippi": "MS", "missouri": "MO", "montana": "MT", "nebraska": "NE", "nevada": "NV", "new hampshire": "NH",
      "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", "ohio": "OH", "oklahoma": "OK",
      "oregon": "OR", "pennsylvania": "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", "tennessee": "TN",
      "texas": "TX", "utah": "UT", "vermont": "VT", "virginia": "VA", "washington": "WA", "west virginia": "WV", "wisconsin": "WI", "wyoming": "WY"}
CC = {"usa": "US", "united states": "US", "us": "US", "america": "US", "canada": "CA", "mexico": "MX", "uk": "GB", "england": "GB",
      "united kingdom": "GB", "scotland": "GB", "wales": "GB", "ireland": "IE", "france": "FR", "germany": "DE", "italy": "IT", "spain": "ES",
      "portugal": "PT", "netherlands": "NL", "greece": "GR", "israel": "IL", "japan": "JP", "china": "CN", "india": "IN", "australia": "AU",
      "new zealand": "NZ", "brazil": "BR", "kenya": "KE", "south africa": "ZA", "philippines": "PH", "thailand": "TH", "costa rica": "CR",
      "jamaica": "JM", "bahamas": "BS", "south korea": "KR", "korea": "KR", "vietnam": "VN", "peru": "PE", "colombia": "CO", "argentina": "AR",
      "chile": "CL", "egypt": "EG", "turkey": "TR", "switzerland": "CH", "austria": "AT", "norway": "NO", "sweden": "SE", "denmark": "DK",
      "iceland": "IS", "poland": "PL", "czechia": "CZ", "hungary": "HU", "croatia": "HR", "dominican republic": "DO", "puerto rico": "PR",
      "guatemala": "GT", "honduras": "HN", "uganda": "UG", "tanzania": "TZ", "ghana": "GH", "nigeria": "NG", "singapore": "SG", "taiwan": "TW"}
_list, _lock, _last_online = None, threading.Lock(), [0.0]


def norm(t):
    t = unicodedata.normalize("NFD", str(t or ""))
    t = "".join(c for c in t if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", t)).strip()


def town_list():
    """normalized name -> [(lon, lat, country, state code, people)], biggest first. None if the list isn't on this Mac."""
    global _list
    with _lock:
        if _list is None and LIST_FILE.exists():
            d = {}
            for line in LIST_FILE.read_text(encoding="utf-8").splitlines():
                if not line or line[0] == "#":
                    continue
                f = line.split("|")
                if len(f) < 7:
                    continue
                e = (float(f[3]), float(f[2]), f[4], f[5], int(f[6] or 0))
                for n in {norm(f[0]), norm(f[1])}:
                    if n:
                        d.setdefault(n, []).append(e)
            for v in d.values():
                v.sort(key=lambda e: -e[4])
            _list = d
    return _list


def from_list(text):
    lst = town_list()
    if not lst:
        return None
    parts = [norm(x) for x in str(text).split(",") if norm(x)]
    if not parts:
        return None
    hits = lst.get(parts[0])
    if not hits:
        return None
    if len(parts) > 1:
        q = parts[-1]
        st = q.upper() if len(q) == 2 else US.get(q)
        cc = CC.get(q) or (q.upper() if len(q) == 2 else None)
        for e in hits:
            if e[2] == "US" and e[3] == st:
                return e
        for e in hits:
            if e[2] == cc:
                return e
    return hits[0]


def _saved_file(proj):
    return pathlib.Path(proj.root) / ".project" / "places.json" if proj else None


def online(name, proj=None):
    """One polite OpenStreetMap lookup (at most one a second), saved in the project. None if not found or offline."""
    f = _saved_file(proj)
    saved = json.loads(f.read_text()) if f and f.exists() else {}
    k = norm(name)
    if k in saved:
        return saved[k]
    wait = 1.1 - (time.time() - _last_online[0])
    if wait > 0:
        time.sleep(wait)
    _last_online[0] = time.time()
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({"format": "json", "limit": 1, "q": name})
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "DirectorMode/2.0 (home video editor)", "Accept-Language": "en"})
        j = json.loads(urllib.request.urlopen(req, timeout=8).read())
    except Exception:  # noqa: BLE001  (offline: try again another time)
        return None
    hit = [round(float(j[0]["lon"]), 4), round(float(j[0]["lat"]), 4)] if j else False
    if f:
        f.parent.mkdir(parents=True, exist_ok=True)
        saved[k] = hit
        f.write_text(json.dumps(saved, indent=1))
    return hit or None


def find(name, proj=None, allow_online=True):
    """{"ll": [lon, lat], "from": "list" | "online"} or None."""
    if not norm(name):
        return None
    e = from_list(name)
    if e:
        return {"ll": [round(e[0], 4), round(e[1], 4)], "from": "list"}
    if allow_online:
        ll = online(name, proj)
        if ll:
            return {"ll": ll, "from": "online"}
    return None


MAPS = {"maproute", "mapflight", "mappin"}


def fill(proj_data, proj=None):
    """Give every map piece in a video its spots (render.py calls this, so a map Claude wrote with only names still works)."""
    for p in proj_data.get("pieces") or []:
        if p.get("what") not in MAPS:
            continue
        s = p.setdefault("set", {})
        for k in (("to",) if p["what"] == "mappin" else ("from", "to")):
            if s.get(k) and not s.get(k + "LL"):
                hit = find(s[k], proj)
                if hit:
                    s[k + "LL"] = hit["ll"]


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
    else:
        print(find(" ".join(sys.argv[1:])) or "Not found")
