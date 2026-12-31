#!/usr/bin/env python3
"""The map's coast, lakes, borders and state lines, from Natural Earth.

Four of Natural Earth's 1:50m files (public domain, 4.2 MB) are trimmed into
src/data/geo.json, which ships inside the page. Detail is spent where an airport
in the table is close enough to zoom in on. Everywhere else a shore only has to
look right from far away. Antarctica is left out, and state lines are kept for
the countries the table covers.

    python tools/geo_natural.py              fetches the four files
    python tools/geo_natural.py some/folder  reads them from there instead

Each outline is one string: points in hundredths of a degree, each as the step
from the one before, packed the way encoded polylines are (five bits a character).
src/ui/map.js unpacks it.
"""
import json, math, pathlib, sys, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
FILES = {"land": "ne_50m_land", "lakes": "ne_50m_lakes",
         "border": "ne_50m_admin_0_boundary_lines_land", "state": "ne_50m_admin_1_states_provinces_lines"}
STATES = {"USA", "CAN", "BRA"}                   # the only ones in the file that the airport table covers

NEAR = 3                                         # degrees from an airport that count as close
FINE, COARSE = 0.02, 0.2                         # how far a shore may move, in degrees at the equator
ISLE, FAR_ISLE = 0.05, 0.9                       # the smallest island kept, across
LAKE, FAR_LAKE = 0.22, 1.6                       # the smallest lake


def read(name, folder):
    if folder:
        return json.loads((folder / f"{name}.geojson").read_text(encoding="utf-8"))
    req = urllib.request.Request(f"{SRC}{name}.geojson", headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def parts(g):
    """Every ring or line of a shape: (points, is it a hole)."""
    t, c = g["type"], g["coordinates"]
    if t == "LineString":
        return [(c, False)]
    if t == "MultiLineString":
        return [(x, False) for x in c]
    return [(r, i > 0) for p in ([c] if t == "Polygon" else c) for i, r in enumerate(p)]


def airports():
    cells = set()
    for a in json.loads((ROOT / "src/data/airports.json").read_text(encoding="utf-8")).values():
        la, lo = math.floor(a[2]), math.floor(a[3])
        cells |= {(lo + i, la + j) for i in range(-NEAR, NEAR + 1) for j in range(-NEAR, NEAR + 1)}
    return cells


def thin(pts, cells):
    """Douglas-Peucker on the map's own projection, with the looser limit away
    from airports. The ends always stay."""
    flat = [(x, math.degrees(math.asinh(math.tan(math.radians(max(-84, min(84, y))))))) for x, y in pts]
    limit = [FINE if (math.floor(x), math.floor(y)) in cells else COARSE for x, y in pts]
    keep, todo = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while todo:
        a, b = todo.pop()
        (x0, y0), (x1, y1) = flat[a], flat[b]
        dx, dy = x1 - x0, y1 - y0
        n, best, at = dx * dx + dy * dy, 1.0, -1
        for i in range(a + 1, b):
            x, y = flat[i]
            t = max(0, min(1, ((x - x0) * dx + (y - y0) * dy) / n)) if n else 0
            d = math.hypot(x - x0 - t * dx, y - y0 - t * dy) / limit[i]
            if d > best:
                best, at = d, i
        if at > 0:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [pts[i] for i in sorted(keep)]


def pack(pts):
    out, px, py = [], 0, 0
    for x, y in pts:
        x, y = round(x * 100), round(y * 100)
        if out and x == px and y == py:
            continue
        for v in (x - px, y - py):
            v = v << 1 if v >= 0 else ~(v << 1)
            while v >= 32:
                out.append(chr((32 | v & 31) + 63))
                v >>= 5
            out.append(chr(v + 63))
        px, py = x, y
    return "".join(out)


def main():
    folder = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
    cells, geo, count = airports(), {"land": [], "lakes": [], "border": [], "state": []}, {}

    def add(kind, pts, ring, small=(0, 0)):
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        close = any((math.floor(x), math.floor(y)) in cells for x, y in pts)
        if max(ys) < -60 or max(max(xs) - min(xs), max(ys) - min(ys)) < small[0 if close else 1]:
            return
        t = thin(pts, cells)
        if len(t) < (4 if ring else 2):
            return
        geo[kind].append(pack(t))
        count[kind] = count.get(kind, 0) + len(t)

    for f in read(FILES["land"], folder)["features"]:
        for r, hole in parts(f["geometry"]):
            add("lakes" if hole else "land", r, True, (0, 0) if hole else (ISLE, FAR_ISLE))      # the Caspian is a hole in Asia
    for f in read(FILES["lakes"], folder)["features"]:
        for r, hole in parts(f["geometry"]):
            if not hole:
                add("lakes", r, True, (LAKE, FAR_LAKE))
    for f in read(FILES["border"], folder)["features"]:
        for l, _ in parts(f["geometry"]):
            add("border", l, False)
    for f in read(FILES["state"], folder)["features"]:
        if f["properties"]["ADM0_A3"] in STATES:
            for l, _ in parts(f["geometry"]):
                add("state", l, False)

    geo["source"] = "Natural Earth 1:50m, public domain"
    text = json.dumps(geo, separators=(",", ":"))
    (ROOT / "src/data/geo.json").write_text(text, encoding="utf-8", newline="\n")
    print(", ".join(f"{len(geo[k])} {k} with {count[k]:,} points" for k in count) + f"; {len(text):,} bytes")


if __name__ == "__main__":
    main()
