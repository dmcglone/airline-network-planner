#!/usr/bin/env python3
"""Fetch what OpenStreetMap has mapped at every airport in the planner's table.

    python tools/airport_osm.py            fetch what is not in osm-cache/ yet
    python tools/airport_osm.py --refresh  fetch everything again

Writes osm-cache/NNN.json, one file per batch of airports, straight from the
Overpass API. The folder is gitignored: it is large, and tools/airport_layouts.py
turns it into the file the planner ships (src/data/layouts.jsonl). Run that next.

The data is (c) OpenStreetMap contributors, under the Open Database Licence.

One batch at a time with a pause between, which is how the public server asks
one-off jobs to behave. The page itself never calls it.
"""
import argparse, gzip, json, pathlib, sys, time, urllib.error, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / "osm-cache"
API = "https://overpass-api.de/api/interpreter"
KINDS = "aerodrome|runway|stopway|taxiway|taxilane|apron|terminal|gate|parking_position|jet_bridge|hangar|tower"
RADIUS = 5000                 # metres from the airport's reference point; a way that reaches inside comes whole
BATCH = 20


def query(airports):
    parts = "".join(f'nwr(around:{RADIUS},{lat},{lon})["aeroway"~"^({KINDS})$"];' for lat, lon in airports)
    return f"[out:json][timeout:170][maxsize:536870912];({parts});out geom;"


def ask(q):
    body = urllib.parse.urlencode({"data": q}).encode()
    for go in range(6):
        req = urllib.request.Request(API, data=body, headers={"User-Agent": "airport-layout-fetch/1.0",
                                                              "Accept-Encoding": "gzip"})
        try:
            with urllib.request.urlopen(req, timeout=200) as r:
                raw = r.read()
                text = gzip.decompress(raw) if r.headers.get("Content-Encoding") == "gzip" else raw
            d = json.loads(text)
            if "remark" in d:                       # a timeout arrives as a normal answer with a remark in it
                raise ValueError(d["remark"])
            return d["elements"], len(raw)
        except (urllib.error.URLError, ValueError, TimeoutError) as e:
            wait = 15 * 2 ** go
            print(f"    {e}; waiting {wait}s", flush=True)
            time.sleep(wait)
    sys.exit("airport_osm: the server kept refusing; run it again later, finished batches are kept")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--refresh", action="store_true")
    args = ap.parse_args()
    table = json.loads((ROOT / "src/data/airports.json").read_text(encoding="utf-8"))
    codes = sorted(table)
    CACHE.mkdir(exist_ok=True)
    total = 0
    for n in range(0, len(codes), BATCH):
        mine = codes[n:n + BATCH]
        out = CACHE / f"{n // BATCH:03d}.json"
        if out.exists() and not args.refresh and json.loads(out.read_text(encoding="utf-8"))["codes"] == mine:
            continue
        got, size = ask(query([(table[c][2], table[c][3]) for c in mine]))
        total += size
        tmp = out.with_suffix(".tmp")
        tmp.write_text(json.dumps({"codes": mine, "elements": got}, separators=(",", ":")), encoding="utf-8")
        tmp.replace(out)
        print(f"{out.name} {mine[0]}-{mine[-1]}: {len(got):,} things, {size // 1024:,} KB", flush=True)
        time.sleep(2)
    print(f"done, {total / 1e6:.1f} MB received")


if __name__ == "__main__":
    main()
