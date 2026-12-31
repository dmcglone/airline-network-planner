#!/usr/bin/env python3
"""The map's coast, lakes, borders and state lines, from Natural Earth.

Five of Natural Earth's files (public domain, 18 MB) are trimmed, the shores from
the 1:10m set and the lines on land from the 1:50m one. Detail is spent where an
airport in the table is close enough to zoom in on. Everywhere else a shore only
has to look right from far away. Antarctica is left out, and state lines are kept
for the countries the table covers. Two files come of it:

    src/data/coast.json  the one the map is drawn with, fetched when it first opens
    src/data/geo.json    a light one inside the page, for the moment before that

    python tools/geo_natural.py              fetches the files
    python tools/geo_natural.py some/folder  reads them from there instead

In the first, every airport is on land. Where the finest shore there is still leaves one in
the water, usually a runway on ground made since, the land is carried out under
its runways, whose places come from src/data/layouts.jsonl (OpenStreetMap).

Each outline is one string: points in steps of 1/`per` of a degree, each as the
step from the one before, packed the way encoded polylines are (five bits a
character). src/ui/map.js unpacks it. `isles` are islands in lakes.
"""
import json, math, pathlib, sys, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
FILES = {"land": "ne_10m_land", "islets": "ne_10m_minor_islands", "lakes": "ne_10m_lakes",
         "border": "ne_50m_admin_0_boundary_lines_land", "state": "ne_50m_admin_1_states_provinces_lines"}
STATES = {"USA", "CAN", "BRA"}                   # the only ones in the file that the airport table covers

# For each file, the steps to a degree, and then how far from an airport, how far a
# shore may move there, and the smallest island and lake kept, all in degrees. The
# last row is everywhere else.
FINE = 500, [(0.3, 0.004, 0.02, 0.05), (1, 0.012, 0.05, 0.12), (3, 0.03, 0.08, 0.3), (999, 0.2, 0.9, 1.6)]
LIGHT = 100, [(0.5, 0.09, 0.2, 0.5), (3, 0.16, 0.45, 1), (999, 0.3, 1, 2)]
MARGIN = 0.14                                    # nautical miles of land round a runway
BRIDGE = 1.5                                     # a gap to the shore narrower than this is filled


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


def closeness(table, tiers):
    """A tenth of a degree at a time, which tier a place is in."""
    out, last = {}, len(tiers) - 1
    for tier in range(last - 1, -1, -1):
        n = round(tiers[tier][0] * 10)
        for a in table.values():
            x0, y0 = math.floor(a[3] * 10), math.floor(a[2] * 10)
            m = min(4 * n, round(n / math.cos(math.radians(min(80, abs(a[2]))))))
            for x in range(x0 - m, x0 + m + 1):
                for y in range(y0 - n, y0 + n + 1):
                    out[x, y] = tier
    return lambda p: out.get((math.floor(p[0] * 10), math.floor(p[1] * 10)), last)


def thin(pts, limits):
    """Douglas-Peucker on the map's own projection, looser away from airports.
    The ends always stay."""
    flat = [(x, math.degrees(math.asinh(math.tan(math.radians(max(-84, min(84, y))))))) for x, y in pts]
    weight = [x ** -2 for x in limits]
    keep, todo = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while todo:
        a, b = todo.pop()
        (x0, y0), (x1, y1) = flat[a], flat[b]
        dx, dy = x1 - x0, y1 - y0
        n, best, at = dx * dx + dy * dy, 1.0, -1
        for i in range(a + 1, b):
            x, y = flat[i]
            x -= x0
            y -= y0
            if n:
                t = (x * dx + y * dy) / n
                if t >= 1:
                    x -= dx
                    y -= dy
                elif t > 0:
                    x -= t * dx
                    y -= t * dy
            d = (x * x + y * y) * weight[i]
            if d > best:
                best, at = d, i
        if at > 0:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [pts[i] for i in sorted(keep)]


def snap(pts, per):
    """To whole steps, without the points that no longer differ."""
    out = []
    for x, y in pts:
        p = (round(x * per), round(y * per))
        if not out or p != out[-1]:
            out.append(p)
    return out


def pack(pts):
    out, px, py = [], 0, 0
    for x, y in pts:
        for v in (x - px, y - py):
            v = v << 1 if v >= 0 else ~(v << 1)
            while v >= 32:
                out.append(chr((32 | v & 31) + 63))
                v >>= 5
            out.append(chr(v + 63))
        px, py = x, y
    return "".join(out)


# ---------- land under every airport ----------
# Rings here are lists of points without the first one again at the end.

def box(r):
    xs, ys = [p[0] for p in r], [p[1] for p in r]
    return min(xs), min(ys), max(xs), max(ys)


def meet(a, b):
    return a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]


def area(r):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:] + r[:1])) / 2


def inside(p, r):
    x, y, c = p[0], p[1], False
    for (a, b), (d, e) in zip(r, r[1:] + r[:1]):
        if (b > y) != (e > y) and x < (d - a) * (y - b) / (e - b) + a:
            c = not c
    return c


def hull(pts):
    def half(ps):
        h = []
        for p in ps:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (p[1] - h[-2][1]) <= (h[-1][1] - h[-2][1]) * (p[0] - h[-2][0]):
                h.pop()
            h.append(p)
        return h[:-1]
    pts = sorted(set(pts))
    return half(pts) + half(pts[::-1])


def edges(r, b):
    """The edges of a ring that come near a box: (where in the ring, from, to)."""
    return [(i, p, q) for i, (p, q) in enumerate(zip(r, r[1:] + r[:1]))
            if not (p[0] < b[0] and q[0] < b[0] or p[0] > b[2] and q[0] > b[2] or p[1] < b[1] and q[1] < b[1] or p[1] > b[3] and q[1] > b[3])]


def trace(s, c, join, b):
    """The pieces of `s` with `c` joined on, or cut out. Follow one outline, and at
    every crossing change to the other. They only cross within the box `b`."""
    s = s if area(s) > 0 else s[::-1]
    c = c if (area(c) > 0) == join else c[::-1]
    on_s, on_c, n = [[] for _ in s], [[] for _ in c], 0
    others = edges(c, b)
    for i, p, q in edges(s, b):
        for j, u, v in others:
            d = (q[0] - p[0]) * (v[1] - u[1]) - (q[1] - p[1]) * (v[0] - u[0])
            if not d:
                continue
            t = ((u[0] - p[0]) * (v[1] - u[1]) - (u[1] - p[1]) * (v[0] - u[0])) / d
            w = ((u[0] - p[0]) * (q[1] - p[1]) - (u[1] - p[1]) * (q[0] - p[0])) / d
            if 0 <= t < 1 and 0 <= w < 1:
                at = (p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]))
                on_s[i].append((t, n, at))
                on_c[j].append((w, n, at))
                n += 1
    if not n:
        return None                              # they do not cross
    def walk(ring, on):
        return [x for i, p in enumerate(ring) for x in [(None, p)] + [(k, at) for _, k, at in sorted(on[i])]]
    ways = [walk(s, on_s), walk(c, on_c)]
    find = [{x[0]: i for i, x in enumerate(w) if x[0] is not None} for w in ways]
    used, out = set(), []
    for start, (k, p) in enumerate(ways[0]):
        if k is not None or start in used or inside(p, c):
            continue
        which, i, ring = 0, start, []
        for _ in range(len(ways[0]) + len(ways[1])):
            k, p = ways[which][i]
            if which == 0:
                used.add(i)
            ring.append(p)
            if k is not None:
                which = 1 - which
                i = find[which][k]
            i = (i + 1) % len(ways[which])
            if which == 0 and i == start:
                break
        out.append(ring)
    return out


def nearest(p, shore, k):
    """The closest point to `p` on any of the edges, and how far it is. `k` squashes longitude."""
    best = (1e9, None)
    for _, (a, b), (c, d) in shore:
        dx, dy = (c - a) * k, d - b
        n = dx * dx + dy * dy
        t = max(0, min(1, ((p[0] - a) * k * dx + (p[1] - b) * dy) / n)) if n else 0
        x, y = a + t * (c - a), b + t * (d - b)
        best = min(best, (math.hypot((x - p[0]) * k, y - p[1]), (x, y)))
    return best


def settle(geo, per, table, runways):
    """Carry the land out under every airport that is still in the water."""
    shapes = {k: [r[:-1] if r[0] == r[-1] else r for r in geo[k]] for k in ("land", "lakes", "isles")}
    boxes = {k: [box(r) for r in v] for k, v in shapes.items()}
    def hit(kind, p):
        return [i for i, b in enumerate(boxes[kind]) if b[0] <= p[0] <= b[2] and b[1] <= p[1] <= b[3] and inside(p, shapes[kind][i])]
    def swap(kind, gone, new):
        for i in sorted(gone, reverse=True):
            del shapes[kind][i], boxes[kind][i]
        shapes[kind] += new
        boxes[kind] += [box(r) for r in new]
    moved = []
    for code, a in table.items():
        p = (a[3] * per, a[2] * per)
        lake = hit("lakes", p) and not hit("isles", p)
        if hit("land", p) and not lake:
            continue
        k, mile = math.cos(math.radians(a[2])), per / 60
        # the runways, half a metre to a unit and south down, or a small square where none are known
        ends = [(x / 3704, -y / 3704) for x, y in runways.get(code, [])] or [(-.3, -.3), (.3, -.3), (.3, .3), (-.3, .3)]
        pad = hull([(p[0] + (x + MARGIN * math.cos(t * math.pi / 4)) * mile / k + 1e-4, p[1] + (y + MARGIN * math.sin(t * math.pi / 4)) * mile + 1e-4)
                    for x, y in ends + [(0, 0)] for t in range(8)])
        kind, reach = "lakes" if lake else "land", 3 * BRIDGE * mile
        near = [r for r, b in zip(shapes[kind], boxes[kind]) if meet(b, (p[0] - reach / k, p[1] - reach, p[0] + reach / k, p[1] + reach))]
        # the narrowest gap between the ground round the runways and the shore
        w, h = 3 * BRIDGE * mile / k, 3 * BRIDGE * mile
        shore = [e for r in near for e in edges(r, (p[0] - w, p[1] - h, p[0] + w, p[1] + h))]
        gap, there = min((nearest(q, shore, k) for q in pad), default=(1e9, None))
        if gap / mile < BRIDGE and not any(trace(r, pad, True, box(pad)) for r in near):
            to = [(there[0] + math.cos(t * math.pi / 4) * .2 * mile / k, there[1] + math.sin(t * math.pi / 4) * .2 * mile) for t in range(8)]
            pad = hull(pad + to)
        b = box(pad)
        if lake:
            for i in range(len(shapes["lakes"]) - 1, -1, -1):
                if meet(boxes["lakes"][i], b):
                    got = trace(shapes["lakes"][i], pad, False, b)
                    if got is not None:
                        swap("lakes", [i], [r for r in got if abs(area(r)) > 4])
            if hit("lakes", p):
                swap("isles", [], [pad])
        else:
            gone = []
            for i, at in enumerate(boxes["land"]):
                if meet(at, b):
                    got = trace(shapes["land"][i], pad, True, b)
                    if got:
                        pad = max(got, key=lambda r: abs(area(r)))
                    if got is not None or inside(shapes["land"][i][0], pad):
                        gone.append(i)
            swap("land", gone, [pad])
        moved.append((code, "lake" if lake else "sea", round(gap / mile, 1)))
    for kind, rings in shapes.items():
        geo[kind] = [r + r[:1] for r in rings]
    return moved


def trim(raw, table, per, tiers):
    tier, geo = closeness(table, tiers), {"land": [], "lakes": [], "isles": [], "border": [], "state": []}

    def add(kind, pts, small=None):
        """`small` is which of a tier's sizes is the least worth keeping."""
        pts = [(p[0], p[1]) for p in pts]
        at = [tier(p) for p in pts]
        x0, y0, x1, y1 = box(pts)
        if y1 < -60 or small and max(x1 - x0, y1 - y0) < tiers[min(at)][small]:
            return
        t = snap(thin(pts, [tiers[i][1] for i in at]), per)
        if len(t) >= (4 if small else 2):
            geo[kind].append(t)

    for name in ("land", "islets"):
        for f in raw[name]:
            for r, hole in parts(f["geometry"]):
                add("lakes" if hole else "land", r, 3 if hole else 2)      # the Caspian is a hole in Asia
    for f in raw["lakes"]:
        for r, hole in parts(f["geometry"]):
            add("isles" if hole else "lakes", r, 2 if hole else 3)
    for name in ("border", "state"):
        for f in raw[name]:
            if name == "border" or f["properties"]["ADM0_A3"] in STATES:
                for l, _ in parts(f["geometry"]):
                    add(name, l)
    return geo


def write(name, geo, per, source):
    out = {k: [pack(snap(r, 1)) for r in v] for k, v in geo.items()} | {"per": per, "source": source}
    text = json.dumps(out, separators=(",", ":"))
    (ROOT / "src/data" / name).write_text(text, encoding="utf-8", newline="\n")
    print(f"{name}:", ", ".join(f"{len(v)} {k} with {sum(map(len, v)):,} points" for k, v in geo.items()) + f"; {len(text):,} bytes")


def main():
    folder = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
    table = json.loads((ROOT / "src/data/airports.json").read_text(encoding="utf-8"))
    raw = {k: read(f, folder)["features"] for k, f in FILES.items()}
    runways = {}
    for line in (ROOT / "src/data/layouts.jsonl").read_text(encoding="utf-8").splitlines():
        d = json.loads(line)
        for _, _, _, q in d.get("rw", []):
            x = y = 0
            for i in range(0, len(q), 2):
                x, y = x + q[i], y + q[i + 1]
                runways.setdefault(d["c"], []).append((x, y))

    source = "Natural Earth 1:10m and 1:50m, public domain"
    write("geo.json", trim(raw, table, *LIGHT), LIGHT[0], source)
    geo = trim(raw, table, *FINE)
    moved = settle(geo, FINE[0], table, runways)
    write("coast.json", geo, FINE[0], source + f". The land under {len(moved)} airports' runways is placed "
          "from OpenStreetMap (c) its contributors, ODbL 1.0")
    print(f"land carried out to {len(moved)} airports, with the gap in nautical miles:", " ".join(f"{c}:{g}" for c, _, g in moved))


if __name__ == "__main__":
    main()
