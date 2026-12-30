#!/usr/bin/env python3
"""Turn osm-cache/ into src/data/layouts.jsonl, the airport maps the planner ships.

    python tools/airport_osm.py        first, to fetch the raw data
    python tools/airport_layouts.py    then this
    python tools/airport_layouts.py --only SJC,PIT    print those, write nothing

One line of JSON per airport, sorted by code, so a refetch diffs by airport. The
first line is the licence notice. The data is (c) OpenStreetMap contributors and
this file, being derived from it, is offered under the same licence, the ODbL.

Coordinates are half metres east and south of the airport's reference point in
airports.json. A line of points is [x, y, dx, dy, dx, dy, ...]. Each airport has

  rw  runways      [ref, width in half metres, paved 1/0, points]
  tw  taxi lines   [points, ...], taxiways first and then lanes; they share exact
                   points where they join, which is how the page finds a way through
  ap  aprons       [[ring, hole, ...], ...]
  tm  terminals    [name, ring, hole, ...]
  hg  hangars      [ring, ...]
  jb  jet bridges  [points, ...]
  tr  towers       [x, y, ...]
  bd  the airport's edge   [ring, ...]
  st  stands       [name, kind, points], tail first and ending where the nose stops.
      kind 3  mapped, and at a gate      kind 2  mapped, away from the gates
      kind 1  a mapped gate whose stand is not, placed square to the wall beside it
      kind 0  not mapped: a place on the apron where few or none are, by the terminal
              if there is one, or beside the runway when that is all there is
  gt  gates mapped with a name

What is left out: roads, car parks, other buildings, and any airport the map has
no runway for. The page draws a plain layout for those.
"""
import argparse, collections, concurrent.futures, json, math, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE, OUT = ROOT / "osm-cache", ROOT / "src/data/layouts.jsonl"
CELL = 0.05
ROOM = 16                     # with fewer places than this mapped, more are put on the apron where they fit
NOTE = "Airport layouts (c) OpenStreetMap contributors, openstreetmap.org/copyright. This file is offered under the Open Database Licence 1.0."


# ---------- plane geometry, in metres, x east and y south ----------
def dist(a, b): return math.hypot(a[0] - b[0], a[1] - b[1])

def near_seg(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = dx * dx + dy * dy
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) if L else 0.0
    q = (a[0] + dx * t, a[1] + dy * t)
    return dist(p, q), q

def inside(p, ring):
    x, y, hit = p[0], p[1], False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit

def in_poly(p, poly): return inside(p, poly[0]) and not any(inside(p, h) for h in poly[1:])

def ring_near(p, ring):
    """Distance to a ring's nearest edge, the point on it and the edge."""
    best = (1e18, None, None)
    for a, b in zip(ring, ring[1:]):
        d, q = near_seg(p, a, b)
        if d < best[0]: best = (d, q, (a, b))
    return best

def area(ring): return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:])) / 2

def centre(ring):
    n = len(ring) - 1
    return (sum(p[0] for p in ring[:n]) / n, sum(p[1] for p in ring[:n]) / n)

def thin(pts, tol, keep=()):
    """Douglas-Peucker, never dropping a point whose index is in `keep`."""
    if len(pts) < 3: return list(range(len(pts)))
    marks = sorted({0, len(pts) - 1, *keep}); out = []
    def cut(i, j):
        worst, at = tol, None
        for k in range(i + 1, j):
            d, _ = near_seg(pts[k], pts[i], pts[j])
            if d > worst: worst, at = d, k
        if at is None: return
        cut(i, at); out.append(at); cut(at, j)
    for i, j in zip(marks, marks[1:]):
        out.append(i); cut(i, j)
    out.append(marks[-1])
    return out


# ---------- the raw data ----------
class Osm:
    """One fetched batch. It holds everything around each of its own airports."""
    def __init__(self, batch):
        self.all, self.grid = {}, collections.defaultdict(set)
        for e in batch["elements"]:
            k = (e["type"], e["id"])
            if k in self.all: continue
            self.all[k] = e
            b = e.get("bounds") or ({"minlat": e["lat"], "maxlat": e["lat"], "minlon": e["lon"], "maxlon": e["lon"]} if "lat" in e else None)
            if not b: continue
            for i in range(math.floor(b["minlat"] / CELL), math.floor(b["maxlat"] / CELL) + 1):
                for j in range(math.floor(b["minlon"] / CELL), math.floor(b["maxlon"] / CELL) + 1):
                    self.grid[i, j].add(k)

    def around(self, lat, lon, m=9000):
        di, dj = m / 111000, m / 111000 / max(0.2, math.cos(math.radians(lat)))
        got = set()
        for i in range(math.floor((lat - di) / CELL), math.floor((lat + di) / CELL) + 1):
            for j in range(math.floor((lon - dj) / CELL), math.floor((lon + dj) / CELL) + 1):
                got |= self.grid.get((i, j), set())
        return [self.all[k] for k in sorted(got)]


def number(s, d):
    m = re.match(r"\s*([\d.]+)\s*(ft|feet|')?", str(s or ""))
    try: v = float(m.group(1)) if m else 0
    except ValueError: v = 0
    if v and m.group(2): v *= 0.3048
    return v if 5 <= v <= 120 else d

def ref_of(t):
    """A stand's or gate's number. One mark can carry several, as in 51;52: the first.
    Some carry words around it, as in Hardstand 14A, and some are words and no number."""
    s = say(re.split(r"[;,/]", t.get("ref") or t.get("name") or "")[0], 40)
    if len(s) > 4 or " " in s:
        m = re.search(r"\b[A-Za-z]{0,3}[- ]?\d+[A-Za-z]{0,2}\b", s)
        s = m.group(0).strip(" -") if m else ""
        s = re.sub(r"^[A-Za-z]{2,3} ", "", s).replace(" ", "")  # "No 5", "de 12", "B 1"
    return s[:6] if re.search(r"\w", s) else ""

# Cargo ramps, private-jet terminals and de-icing pads: real, and nowhere a passenger boards.
PRIVATE = re.compile(r"(?i)cargo|carga|cargas|kargo|freight|fracht|\bfret\b|fed ?ex|\bups\b|\bdhl\b|general aviation|aviaci[oó]n general|avia[cç][aã]o geral|aviazione generale|allgemeine luftfahrt|"
                     r"aviation d.affaire|aviation g[eé]n[eé]rale|\baviation\b|\bfbo\b|\bgat\b|\bga\b|jet cent|signature|million air|executive|private|\bvip\b|de-?ic|fuel|avgas|hangar|hanger|maintenance|helip|military")
def private(t): return bool(PRIVATE.search(" ".join(t.get(k, "") for k in ("ref", "name"))))

# Closed, torn down or not built yet. Descriptions are not read: "former domestic
# terminal, now part of Terminal 2" is open.
SHUT = re.compile(r"(?i)\b(closed|cerrad[oa]|fechad[oa]|disused|abandoned|former|eski)\b")
def shut(t): return any(t.get(k, "no") != "no" for k in ("disused", "abandoned", "demolished", "razed", "construction")) or t.get("access") == "closed" or t.get("ref") == "X" or bool(SHUT.search(t.get("name", "") + " " + t.get("ref", "")))

def say(s, n=24): return re.sub(r"[<>&\"\x00-\x1f]", "", str(s or "")).strip()[:n]


def rings_of(e, xy):
    """An area as [outer, hole, ...] for each outer ring it has."""
    if e["type"] == "way":
        g = [xy(p["lat"], p["lon"]) for p in e.get("geometry", []) if p]
        return [[g]] if len(g) > 3 and dist(g[0], g[-1]) < 0.5 else []
    parts = {"outer": [], "inner": []}
    for m in e.get("members", []):
        g = [xy(p["lat"], p["lon"]) for p in m.get("geometry") or [] if p]
        if len(g) > 1: parts["inner" if m.get("role") == "inner" else "outer"].append(g)
    def join(lines):
        rings, lines = [], [list(x) for x in lines]
        while lines:
            r = lines.pop(0)
            while dist(r[0], r[-1]) > 0.5:
                for i, x in enumerate(lines):
                    if dist(x[0], r[-1]) < 0.5: r += lines.pop(i)[1:]; break
                    if dist(x[-1], r[-1]) < 0.5: r += lines.pop(i)[::-1][1:]; break
                else: break
            if len(r) > 3 and dist(r[0], r[-1]) < 0.5: rings.append(r)
        return rings
    out = [[r] for r in join(parts["outer"])]
    for h in join(parts["inner"]):
        for poly in out:
            if inside(h[0], poly[0]): poly.append(h); break
    return out


# ---------- one airport ----------
def layout(osm, code, table):
    lat0, lon0 = table[code][2], table[code][3]
    r = math.radians(lat0)
    ky = 111132.92 - 559.82 * math.cos(2 * r) + 1.175 * math.cos(4 * r)
    kx = 111412.84 * math.cos(r) - 93.5 * math.cos(3 * r)
    xy = lambda lat, lon: ((lon - lon0) * kx, -(lat - lat0) * ky)
    here = osm.around(lat0, lon0)
    kind = lambda e: e["tags"]["aeroway"]

    # Which mapped airport is this one, and which are its neighbours?
    mine, others = None, []
    fields = []
    for e in here:
        if kind(e) != "aerodrome": continue
        polys = rings_of(e, xy) if e["type"] != "node" else []
        iata = e["tags"].get("iata", "")
        at = xy(e["lat"], e["lon"]) if e["type"] == "node" else None
        d = min([0 if in_poly((0, 0), p) else ring_near((0, 0), p[0])[0] for p in polys], default=math.hypot(*at) if at else 1e9)
        if code in iata.split(";"): d -= 1e6
        elif iata: d += 1500                        # another airport's code: only if nothing else is close
        fields.append((d, e["id"], polys, iata, "heli" in e["tags"].get("name", "").lower()))
    fields.sort(key=lambda f: f[:2])
    # Often mapped twice: a point with the code, and an outline with no code or the same.
    if fields and not fields[0][2]:
        off = lambda f: min(0 if in_poly((0, 0), p) else ring_near((0, 0), p[0])[0] for p in f[2])
        twin = next((f for f in fields[1:] if f[2] and (code in f[3].split(";") and off(f) < 3500 or not f[3] and off(f) < 600 and not f[4])), None)
        if twin: fields.remove(twin); fields[0] = (*fields[0][:2], twin[2], *fields[0][3:])
    # A code that belongs to another airport in the table, unless both are one place under an old and a new code.
    foreign = lambda c: c in table and math.hypot(*xy(table[c][2], table[c][3])) > 1000
    if fields and fields[0][0] < 2500 and (code in fields[0][3].split(";") or not foreign(fields[0][3])):
        mine = list(fields[0][2])
        # The air force's half of a shared field is outlined apart, with no code: it counts as this one.
        for f in fields[1:]:
            if not f[3]: mine += [p for p in f[2] if any(ring_near(q, p[0])[0] < 150 or in_poly(q, p) for m in fields[0][2] for q in m[0])]
        others = [p for f in fields[1:] for p in f[2] if p not in mine and not any(in_poly(centre(p[0]), m) for m in mine)]
    else:
        others = [p for f in fields for p in f[2]]
    def ours(pts):
        ps = pts[::max(1, len(pts) // 12)] + [pts[-1]]
        if mine:
            if any(in_poly(p, m) for p in ps for m in mine): return True
            if any(in_poly(p, o) for p in ps for o in others): return False
            return min(ring_near(p, m[0])[0] for p in ps for m in mine) < 120
        return min(math.hypot(*p) for p in ps) < 2500 and not any(in_poly(p, o) for p in ps for o in others)

    line = lambda e: [xy(p["lat"], p["lon"]) for p in e["geometry"]] if e["type"] == "way" and all(e.get("geometry") or [None]) else []
    L = collections.defaultdict(list)
    for e in here:
        k = kind(e)
        if k == "aerodrome": continue
        if e["type"] == "node":
            p = xy(e["lat"], e["lon"])
            if ours([p]): L[k + ".n"].append((e, p))
            continue
        if k in ("apron", "terminal", "hangar", "tower"):
            for poly in rings_of(e, xy):
                if ours(poly[0]): L[k].append((e, poly))
            continue
        g = line(e)
        if len(g) > 1 and ours(g): L[k].append((e, g))

    # Runways. One is often mapped in pieces, with its displaced ends apart; the
    # pieces that share a point and a line are one runway.
    runs = []
    if any(not shut(e["tags"]) for e, _ in L["runway"]): L["runway"] = [x for x in L["runway"] if not shut(x[0]["tags"])]
    for e, g in sorted(L["runway"], key=lambda x: -sum(dist(a, b) for a, b in zip(x[1], x[1][1:]))):
        if e["nodes"][0] == e["nodes"][-1]: continue            # drawn as an area as well
        runs.append({"ref": say(e["tags"].get("ref"), 9), "w": number(e["tags"].get("width"), 0), "n": list(e["nodes"]), "g": g,
                     "soft": bool(re.search(r"grass|gravel|dirt|unpaved|sand|earth|ground|clay|water|snow|ice|soil|turf|compacted", e["tags"].get("surface", "")))})
    # Drawn as an area and nothing else: the line down its middle.
    for e, g in L["runway"] if not runs else []:
        a, b = max(zip(g, g[1:]), key=lambda s: dist(*s)); d = dist(a, b)
        if d < 300: continue
        u = ((b[0] - a[0]) / d, (b[1] - a[1]) / d); w = abs(area(g)) / d
        side = 1 if area(g) * 1 > 0 else -1; c = ((a[0] + b[0]) / 2 - u[1] * side * w / 2, (a[1] + b[1]) / 2 + u[0] * side * w / 2)
        runs.append({"ref": say(e["tags"].get("ref"), 9), "w": min(80, w), "n": [("made", e["id"], i) for i in (0, 1)], "g": [(c[0] - u[0] * d / 2, c[1] - u[1] * d / 2), (c[0] + u[0] * d / 2, c[1] + u[1] * d / 2)], "soft": False})
    merged = True
    while merged:
        merged = False
        for i, a in enumerate(runs):
            for j, b in enumerate(runs):
                if i == j: continue
                for fa in (0, 1):
                    for fb in (0, 1):
                        an, ag = (a["n"], a["g"]) if fa else (a["n"][::-1], a["g"][::-1])
                        bn, bg = (b["n"], b["g"]) if fb else (b["n"][::-1], b["g"][::-1])
                        if merged or an[-1] != bn[0]: continue
                        h = math.atan2(ag[-1][1] - ag[0][1], ag[-1][0] - ag[0][0]) - math.atan2(bg[-1][1] - bg[0][1], bg[-1][0] - bg[0][0])
                        if math.cos(h) < 0.998: continue
                        a["n"], a["g"] = an + bn[1:], ag + bg[1:]
                        a["ref"] = a["ref"] or b["ref"]; a["w"] = max(a["w"], b["w"]); runs.pop(j); merged = True
                if merged: break
            if merged: break
    length = lambda g: sum(dist(a, b) for a, b in zip(g, g[1:]))
    runs = [x for x in runs if length(x["g"]) > 350]
    if not runs: return None
    for x in runs: x["w"] = x["w"] or (45 if length(x["g"]) > 2300 else 30 if length(x["g"]) > 1100 else 23)

    # Taxi lines keep every point where two lines meet.
    lines = [(e, g) for k in ("taxiway", "taxilane") for e, g in L[k] if e["nodes"][0] != e["nodes"][-1] or length(g) > 150]
    lines = [(e, g) for e, g in lines if e["tags"].get("area") != "yes"]
    for k in ("parking_position", "parking_position.n", "gate.n"): L[k] = [x for x in L[k] if not shut(x[0]["tags"])]
    parks = [(e, g) for e, g in L["parking_position"]]
    uses = collections.Counter(n for x in runs for n in x["n"])
    for e, g in lines + parks: uses.update(set(e["nodes"]))
    snap = lambda p: (round(p[0] * 2), round(p[1] * 2))
    def pack(pts, tol=0.6, keep=()):
        q = [snap(pts[i]) for i in thin(pts, tol, keep)]
        q = [p for i, p in enumerate(q) if not i or p != q[i - 1]]
        out = [*q[0]]
        for a, b in zip(q, q[1:]): out += [b[0] - a[0], b[1] - a[1]]
        return out
    joints = lambda ids: [i for i, n in enumerate(ids) if uses[n] > 1]
    rw = [[x["ref"], round(x["w"] * 2), 0 if x["soft"] else 1, pack(x["g"], 0.6, joints(x["n"]))] for x in runs]
    tw = [pack(g, 0.6, joints(e["nodes"])) for e, g in lines]

    def called(t):
        ref = re.sub(r"^(?i:terminal|t) ?", "", t.get("ref", ""))
        return say(t.get("name") or ("Terminal " + ref if re.fullmatch(r"\d?[A-Z]?|[A-Z]\d", ref) and ref else ""), 40)
    built = [(e, poly) for e, poly in L["terminal"] if abs(area(poly[0])) > 60]
    # A small field may have nothing else, and then the private terminal is the terminal.
    closed = []
    for no in (shut, private):
        if any(not no(e["tags"]) for e, _ in built):
            gone = [x for x in built if no(x[0]["tags"])]; built = [x for x in built if not no(x[0]["tags"])]
            L["hangar"] += [x for x in gone if x[0]["tags"].get("construction", "no") == "no"]     # not there yet, so not drawn
            if no is shut: closed = [poly for _, poly in gone]
    terms = [(called(e["tags"]), poly) for e, poly in built]
    aprons = [poly for _, poly in L["apron"] if abs(area(poly[0])) > 200]
    hangars = [poly for _, poly in L["hangar"] if abs(area(poly[0])) > 250]
    walls = [poly for _, poly in terms] + hangars
    lanes = [p for _, g in lines for p in g] + [p for x in runs for p in x["g"]]
    bridges = [(e, g) for e, g in L["jet_bridge"] if length(g) < 160]
    gates = [(ref_of(e["tags"]), p) for e, p in L["gate.n"] if not private(e["tags"])]
    if closed:                                                  # its gates and bridges closed with it
        far = lambda p, polys: min(0 if in_poly(p, c) else ring_near(p, c[0])[0] for c in polys)
        gone = lambda p: far(p, closed) < min(400, far(p, [t for _, t in terms]))
        gates = [x for x in gates if not gone(x[1])]; bridges = [x for x in bridges if not gone(x[1][0])]
    wall_near = lambda p: min((ring_near(p, poly[0]) for _, poly in terms), default=(1e9, None, None), key=lambda x: x[0])
    in_wall = lambda p: any(in_poly(p, w) for w in walls)

    # Stands that are mapped. The nose is the end by the building; with none near,
    # it is the end that no taxi line reaches.
    on_lane = {n for e, _ in lines for n in e["nodes"]} | {n for x in runs for n in x["n"]}
    stands = []
    def clear(p, d): return all(dist(p, s["p"]) >= d for s in stands)
    for e, g in parks:
        ids = e["nodes"]
        if ids[0] == ids[-1]:                                   # drawn as an area
            c = centre(g); w, q, _ = wall_near(c)
            if w < 90 and w > 1:
                u = ((q[0] - c[0]) / w, (q[1] - c[1]) / w); g = [(c[0] - u[0] * 18, c[1] - u[1] * 18), (c[0] + u[0] * 16, c[1] + u[1] * 16)]
            else: continue
        else:
            a, b = wall_near(g[0])[0], wall_near(g[-1])[0]
            if ids[0] in on_lane and ids[-1] not in on_lane: flip = False
            elif ids[-1] in on_lane and ids[0] not in on_lane: flip = True
            else: flip = a < b
            if min(a, b) < 70 and abs(a - b) > 8: flip = a < b
            if flip: g = g[::-1]
        if length(g) < 6: continue
        stands.append({"ref": ref_of(e["tags"]), "g": g, "p": g[-1], "way": e, "own": private(e["tags"])})
    lane_at = collections.defaultdict(list)
    for e, g in lines:
        for i, n in enumerate(e["nodes"]): lane_at[n].append((g, i))
    for e, p in L["parking_position.n"]:
        if not clear(p, 9): continue
        w, q, _ = wall_near(p)
        g = None
        if e["id"] in lane_at:                                  # the end of a lead-in line
            G, i = lane_at[e["id"]][0]
            if i in (0, len(G) - 1) and len(lane_at[e["id"]]) == 1:
                G = G if i else G[::-1]
                back = next((x for x in G[-2::-1] if dist(x, p) > 6), None)
                if back:
                    d = dist(back, p); u = ((p[0] - back[0]) / d, (p[1] - back[1]) / d); g = [(p[0] - u[0] * 24, p[1] - u[1] * 24), p]
        if not g and 1 < w < 110:
            u = ((q[0] - p[0]) / w, (q[1] - p[1]) / w)
            nose = min(8.0, max(0.0, w - 7)); g = [(p[0] - u[0] * 24, p[1] - u[1] * 24), (p[0] + u[0] * nose, p[1] + u[1] * nose)]
        if not g:                                               # out in the open: point away from the nearest line
            q = min(lanes, key=lambda x: dist(x, p), default=None)
            if not q or dist(q, p) < 1: continue
            d = dist(q, p); u = ((p[0] - q[0]) / d, (p[1] - q[1]) / d); g = [(p[0] - u[0] * 20, p[1] - u[1] * 20), (p[0] + u[0] * 8, p[1] + u[1] * 8)]
        if not in_wall(g[-1]): stands.append({"ref": ref_of(e["tags"]), "g": g, "p": g[-1], "own": private(e["tags"])})

    # Which gate is each stand's? Nearest pairs first; then a second stand may share
    # a gate, since one gate often serves a wide aircraft or two small ones.
    pairs = sorted((dist(p, s["p"]) - (12 if s["ref"] and s["ref"] == ref else 0), i, j) for i, (ref, p) in enumerate(gates) for j, s in enumerate(stands) if not s["own"] and dist(p, s["p"]) < 65)
    taken = set()
    for once in (True, False):
        for d, i, j in pairs:
            s = stands[j]
            if "gate" in s or (once and i in taken) or (not once and d > 40): continue
            s["gate"] = i; s["again"] = not once; taken.add(i)
    for s in stands:
        if "gate" in s or s["own"]: continue
        for e, g in bridges:
            if min(near_seg(s["p"], g[0], g[-1])[0], dist(s["p"], g[0]), dist(s["p"], g[-1])) < 24: s["bridge"] = ref_of({"ref": e["tags"].get("ref")}); break

    # Gates whose stand nobody has mapped: square to the wall, nose 14 m off it.
    def fits(nose, u, gap, bare=False):
        mid, tail = (nose[0] - u[0] * 18, nose[1] - u[1] * 18), (nose[0] - u[0] * 36, nose[1] - u[1] * 36)
        side = [(mid[0] - u[1] * s, mid[1] + u[0] * s) for s in (-15, 15)]
        if any(in_wall(p) for p in (nose, mid, tail, *side)): return False
        if not all(dist(nose, s["p"]) >= gap for s in stands): return False
        if any(near_seg(mid, a, b)[0] < 38 + x["w"] / 2 for x in runs for a, b in zip(x["g"], x["g"][1:])): return False
        return bare or any(in_poly(mid, a) for a in aprons) or min((dist(mid, p) for p in lanes), default=1e9) < 95
    for i, (ref, p) in enumerate(gates):
        if i in taken: continue
        w, q, edge = wall_near(p)
        if w > 45 or not edge: continue
        d = dist(*edge)
        if d < 1: continue
        n = ((edge[1][1] - edge[0][1]) / d, -(edge[1][0] - edge[0][0]) / d)
        for s in (1, -1):
            u = (n[0] * s, n[1] * s)                            # the way the nose points, into the wall
            nose = (q[0] - u[0] * 14, q[1] - u[1] * 14)
            if in_wall((q[0] - u[0] * 2, q[1] - u[1] * 2)) or not fits(nose, u, 27): continue
            stands.append({"ref": "", "g": [(nose[0] - u[0] * 34, nose[1] - u[1] * 34), nose], "p": nose, "gate": i, "made": True})
            taken.add(i); break

    # Still nothing: places on the apron, along the terminal's walls if it has any.
    to_field = lambda p: min(near_seg(p, a, b) for g in [g for _, g in lines] + [x["g"] for x in runs] for a, b in zip(g, g[1:]))
    if sum(1 for s in stands if "gate" in s or "bridge" in s or wall_near(s["p"])[0] < 120) == 0:
        def along(ring, off, sign, most):
            for a, b in zip(ring, ring[1:]):
                d = dist(a, b)
                if d < 18: continue
                n = ((b[1] - a[1]) / d * sign, -(b[0] - a[0]) / d * sign)
                k = max(1, int((d + 14) // 42))
                for i in range(k):
                    t = (i + 0.5) / k; q = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
                    nose = (q[0] - n[0] * off, q[1] - n[1] * off)
                    if sum(1 for s in stands if s.get("free")) >= most: return
                    mid = (nose[0] - n[0] * 18, nose[1] - n[1] * 18)
                    # With no apron to say which side of the building is the airfield, it is the side facing a taxi line.
                    f = to_field(q)
                    if (any(in_poly(nose, x) and in_poly(mid, x) for x in aprons) if aprons else (q[0] - f[1][0]) * n[0] + (q[1] - f[1][1]) * n[1] > 0.6 * f[0]) and fits(nose, n, 41, not aprons):
                        stands.append({"ref": "", "g": [(nose[0] - n[0] * 30, nose[1] - n[1] * 30), nose], "p": nose, "free": True})
        for _, poly in sorted(terms, key=lambda t: -abs(area(t[1][0]))):
            for s in (1, -1): along(poly[0], 22, s, 24)
        if not any(s.get("free") for s in stands):
            for poly in sorted(aprons, key=lambda q: -abs(area(q[0]))):
                for s in (1, -1): along(poly[0], 6, s, 12)
        # Only a runway, or nothing with room on it: a few places beside it, level with the terminal.
        if not any(s.get("free") for s in stands):
            a, b = runs[0]["g"][0], runs[0]["g"][-1]; d = dist(a, b); u = ((b[0] - a[0]) / d, (b[1] - a[1]) / d)
            to = centre(max(terms, key=lambda t: abs(area(t[1][0])))[1][0]) if terms else (0, 0)
            t = max(0.15, min(0.85, ((to[0] - a[0]) * u[0] + (to[1] - a[1]) * u[1]) / d)); m = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
            n = (-u[1], u[0]) if (to[0] - m[0]) * -u[1] + (to[1] - m[1]) * u[0] > 0 else (u[1], -u[0])
            for k in range(-4, 5):
                nose = (m[0] + u[0] * 45 * k + n[0] * 150, m[1] + u[1] * 45 * k + n[1] * 150)
                if fits(nose, n, 41, True): stands.append({"ref": "", "g": [(nose[0] - n[0] * 30, nose[1] - n[1] * 30), nose], "p": nose, "free": True})

    # Few gates and room on the concrete: more places, noses to its edge, nearest the terminal first.
    have = lambda: sum(1 for s in stands if s.get("free") or not s.get("own"))
    if have() < ROOM and aprons:
        base = centre(max(terms, key=lambda t: abs(area(t[1][0])))[1][0]) if terms else stands[0]["p"] if stands else (0, 0)
        spots = []
        for poly in aprons:
            sign = 1 if area(poly[0]) < 0 else -1
            for a, b in zip(poly[0], poly[0][1:]):
                d = dist(a, b)
                if d < 24: continue
                n = ((b[1] - a[1]) / d * sign, -(b[0] - a[0]) / d * sign)
                if in_poly(((a[0] + b[0]) / 2 + n[0], (a[1] + b[1]) / 2 + n[1]), poly): n = (-n[0], -n[1])       # out of the apron
                k = max(1, int(d // 42))
                for i in range(k):
                    t = (i + 0.5) / k; q = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); w = wall_near(q)[0]; off = 22 if w < 16 else 8
                    nose, mid = (q[0] - n[0] * off, q[1] - n[1] * off), (q[0] - n[0] * (off + 18), q[1] - n[1] * (off + 18))
                    if dist(q, base) < 700 and in_poly(nose, poly) and in_poly(mid, poly) and to_field(mid)[0] > 22: spots.append((dist(q, base), nose, n))
        for _, nose, n in sorted(spots):
            if have() >= ROOM: break
            if fits(nose, n, 41): stands.append({"ref": "", "g": [(nose[0] - n[0] * 30, nose[1] - n[1] * 30), nose], "p": nose, "free": True})

    out = []
    for s in stands:
        ref = gates[s["gate"]][0] if "gate" in s else ""
        if s.get("again") and s["ref"]: ref = s["ref"]
        name = ref or s.get("bridge", "") or ("" if s.get("own") else s["ref"])
        # Nose up to an open terminal is a gate, whether or not anybody has mapped the door.
        k = 0 if s.get("free") else 1 if s.get("made") else 3 if "gate" in s or "bridge" in s or not s.get("own") and wall_near(s["p"])[0] < 32 else 2
        keep = joints(s["way"]["nodes"]) if "way" in s and len(s["way"]["nodes"]) == len(s["g"]) else []
        if keep and dist(s["g"][0], (xy(s["way"]["geometry"][0]["lat"], s["way"]["geometry"][0]["lon"]))) > 0.5: keep = [len(s["g"]) - 1 - i for i in keep]
        out.append([name, k, pack(s["g"], 0.5, keep)])
    out.sort(key=lambda s: (-s[1], [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", s[0])].__repr__()))

    poly = lambda p, tol: [pack(r, tol) for r in p]
    d = {"c": code, "rw": rw, "tw": tw, "ap": [poly(p, 1.0) for p in aprons], "tm": [[n, *poly(p, 0.7)] for n, p in terms],
         "hg": [pack(p[0], 1.0) for p in hangars], "jb": [pack(g, 0.5) for _, g in bridges],
         "tr": [v for _, p in L["tower"] for v in snap(centre(p[0]))] + [v for _, p in L["tower.n"] for v in snap(p)],
         "bd": [pack(p[0], 6.0) for p in mine or []], "st": out, "gt": sum(1 for ref, _ in gates if ref)}
    return {k: v for k, v in d.items() if v not in ([], 0)}


def convert(job):
    path, only, table = job
    batch = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    codes = [c for c in batch["codes"] if c in table and (not only or c in only)]
    osm = Osm(batch) if codes else None
    return [(c, layout(osm, c, table)) for c in codes]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", help="codes to print, comma separated; writes nothing")
    args = ap.parse_args()
    table = json.loads((ROOT / "src/data/airports.json").read_text(encoding="utf-8"))
    files = sorted(CACHE.glob("*.json"))
    if not files: sys.exit("airport_layouts: osm-cache/ is empty; run tools/airport_osm.py first")
    only = set(args.only.split(",")) if args.only else None
    got = {}
    with concurrent.futures.ProcessPoolExecutor(max_workers=6) as pool:
        for part in pool.map(convert, [(str(f), only, table) for f in files]): got.update(part)
    rows, none, tally = [], [], collections.Counter()
    for c in sorted(got):
        d = got[c]
        if not d: none.append(c); continue
        rows.append(json.dumps(d, separators=(",", ":"), ensure_ascii=False))
        tally[max((s[1] for s in d.get("st", [])), default=-1)] += 1
        if only: print(c, len(rows[-1]), "bytes", {k: len(v) if isinstance(v, list) else v for k, v in d.items()}, collections.Counter(s[1] for s in d.get("st", [])))
    print(f"{len(rows):,} airports, {sum(map(len, rows)) / 1e6:.1f} MB; best stands {dict(sorted(tally.items(), reverse=True))}; {len(none)} without a runway: {' '.join(none[:60])}")
    if only: return
    missing = sorted(set(table) - set(got))
    if missing: print(f"NOT FETCHED YET: {len(missing):,} airports, so they are not in the file")
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text("\n".join([json.dumps({"licence": NOTE}, ensure_ascii=False), *rows]) + "\n", encoding="utf-8", newline="\n")
    tmp.replace(OUT)
    print(f"wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
