#!/usr/bin/env python3
"""Concatenate src/ into dist/planner.html.

dist/planner.html is an OUTPUT. Never hand-edit it — edit the part in src/ and
rebuild, or your change is silently reverted by the next build.

src/manifest.json lists the parts in document order. Two entries are generated
rather than copied:
  @net  the airport table, the demand data, the station list, and the route
        seed taken from network.json — plus the config, fleet and Form 41
        economics blocks
  @geo  the coastline and border geometry, the light version where the page can
        fetch the fine one
Everything else is copied through verbatim.
"""
import argparse, base64, functools, hashlib, shutil, json, pathlib, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent
D = ROOT / "src/data"

def load(name):
    return json.loads((D / name).read_text(encoding="utf-8"))

def block(tag, obj):
    """A JSON island. '</' is escaped so a string in the data can never close
    the script tag early."""
    body = json.dumps(obj, separators=(",", ":"), sort_keys=True).replace("</", "<\\/")
    return f'<script type="application/json" id="{tag}">{body}</script>'

def gen_net(defer_demand=False):
    """Assemble the data blocks that ship inside the page.

    The DB1C demand file is 192 KB gzipped, over half the compressed payload,
    and the engine does not need it: a schedule is built from routes, fleet and
    geography. It only feeds the demand column, the Grow tab and the revenue
    model. So the web build leaves it out of the document and fetches it after
    first paint, which roughly halves time-to-interactive on a slow connection.

    The artifact build still inlines it, because a body-only fragment pasted
    into another page has nowhere reliable to fetch a sibling file from.
    """
    state = json.loads((ROOT / "network.json").read_text(encoding="utf-8"))["state"]
    net = {"airports": load("airports.json"),
           "routes":   state["routes"],
           "stations": load("stations.json")}
    if defer_demand:
        net["demandUrl"] = demand_file()[0]
        net["coastUrl"] = coast_file()[0]
        net["layoutsUrl"] = layout_files()[0] + "/"
        net["layoutsNone"] = " " + " ".join(sorted(set(net["airports"]) - set(layouts()))) + " "
    else:
        net["demand"] = demand()
        # One file has nowhere to fetch the rest from, so it carries the bases of
        # the airlines it ships with and draws a plain layout anywhere else.
        starts = [s["state"] for s in load("starters.json")["starters"]]
        carry = set(net["stations"]) | {c for s in starts for c in s.get("stations", [])}
        net["layouts"] = {c: json.loads(layouts()[c]) for c in sorted(carry) if c in layouts()}
    return "\n".join([block("net", net), block("cfg", load("config.json")),
                      block("fleet", load("fleet.json")),
                      block("frames", load("airframes.json")),
                      block("starters", load("starters.json")),
                      block("econ", load("economics.json")),
                      block("intl", load("intl_demand.json"))])

def demand():
    """DB1C for US markets, with the international rows from tools/intl_pax.py
    beside it. One object, so the web fetch, the inlined artifact and a saved
    page all carry both or neither."""
    d = load("dot_db1c.json")
    d["intlPax"] = load("intl_pax.json")
    return d

def demand_file():
    """The deferred demand file's name and text. The page fetches it with
    cache: "force-cache", so under a fixed name a browser that had loaded the
    file once kept that copy: when the international rows shipped, returning
    visitors never got them. The name carries a hash of the contents instead,
    so new data is a new address and unchanged data stays cached."""
    text = json.dumps(demand(), separators=(",", ":"))
    return f"demand.{hashlib.sha256(text.encode('utf-8')).hexdigest()[:12]}.json", text

def coast_file():
    """The fine shore the page fetches when the map first opens, named by a hash
    for the reason demand_file() gives."""
    text = (D / "coast.json").read_text(encoding="utf-8")
    return f"coast.{hashlib.sha256(text.encode('utf-8')).hexdigest()[:12]}.json", text

@functools.lru_cache(maxsize=1)
def layouts():
    """The airport layouts tools/airport_layouts.py makes, code -> its line."""
    f = D / "layouts.jsonl"
    rows = f.read_text(encoding="utf-8").splitlines()[1:] if f.exists() else []      # the first line is the licence
    return {json.loads(r)["c"]: r for r in rows}

@functools.lru_cache(maxsize=1)
def layout_files():
    """The folder the web build puts one file an airport in, and what goes in it.
    Named by a hash of the contents, for the reason demand_file() gives."""
    rows = layouts()
    return f"ap.{hashlib.sha256(chr(10).join(rows.values()).encode('utf-8')).hexdigest()[:12]}", rows

def write_layouts(dist):
    """Thousands of small files, so a folder that is already complete is kept.
    serve.py may be building at the same moment, so each build writes in a folder
    of its own and only a whole one takes the real name."""
    name, rows = layout_files()
    home = dist / name
    whole = lambda: home.is_dir() and sum(1 for _ in home.iterdir()) == len(rows)
    for old in dist.glob("ap.*"):
        if old.is_dir() and (old.name != name or not whole()):
            shutil.rmtree(old, ignore_errors=True)
    if whole():
        return
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="writing-", dir=dist))
    try:
        for code, row in rows.items():
            # Windows keeps some names, such as CON and PRN, for itself
            (tmp / f"{code}_.json").write_text(row, encoding="utf-8")
        try:
            tmp.rename(home)
        except OSError:
            if not whole():                 # the other build may have got there first
                raise
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

def gen_geo(defer=False):
    """A page that can fetch the fine shore carries a light one to start with."""
    return "</script>\n" + block("geo", load("geo.json" if defer else "coast.json"))

def gen_fonts():
    """The display face, Barlow Condensed (SIL OFL 1.1, src/assets/fonts/OFL.txt),
    as data inside the stylesheet. The page then makes no font request and
    nothing leaves the origin, which is why the Google Fonts links were removed,
    and the single-file builds keep it too. Latin subset, only the two weights
    the CSS uses; swap paints text at once in the fallback face."""
    rules = []
    for w in (600, 700):
        data = base64.b64encode((ROOT / f"src/assets/fonts/barlow-condensed-latin-{w}.woff2")
                                .read_bytes()).decode("ascii")
        rules.append('@font-face{font-family:"Barlow Condensed";font-style:normal;'
                     f'font-weight:{w};font-display:swap;'
                     f'src:url(data:font/woff2;base64,{data}) format("woff2")}}')
    return "\n".join(rules)

GENERATED = {"@net": gen_net, "@geo": gen_geo, "@fonts": gen_fonts}

def build(defer_demand=False):
    out = []
    for rel in json.load(open(ROOT / "src/manifest.json")):
        if rel in GENERATED:
            fn = GENERATED[rel]
            out.append(fn() if fn is gen_fonts else fn(defer_demand))
            continue
        p = ROOT / rel
        if not p.exists():
            sys.exit(f"build: missing part {rel}")
        out.append(p.read_text(encoding="utf-8"))
    return "\n".join(out)

# The Artifact runtime wraps published content in its own
# <!doctype html><html><head charset…><body> skeleton, so the artifact target
# must NOT carry those tags. A file served by a web server gets no such
# wrapper: without <meta charset> the browser decodes this UTF-8 document as
# Latin-1, "À-ÿ" inside a regex becomes an out-of-order character range, and
# the whole boot script dies on load. That shipped nothing only because it was
# caught over HTTP — file:// happens to sniff the encoding correctly.
def inject_site_urls(html):
    """Fill in the absolute URLs the social crawlers need.

    og:image and og:url have to be absolute — a crawler does not resolve a
    relative path and cannot fetch a data URI. The address is in config.json
    rather than hardcoded here, so pointing the site at a real domain is one
    line of data, not a code change.
    """
    url = (load("config.json").get("site") or {}).get("url", "").rstrip("/")
    if not url:
        return html          # no address configured: ship without the cards
    tags = (f'<meta property="og:url" content="{url}/">\n'
            f'<meta property="og:image" content="{url}/og.png">\n'
            f'<meta name="twitter:image" content="{url}/og.png">\n')
    return html.replace('<meta property="og:type"', tags + '<meta property="og:type"', 1)

def wrap_standalone(html):
    """Turn the artifact body into a complete, self-describing document."""
    head = ('<!doctype html>\n<html lang="en">\n<head>\n'
            '<meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width,initial-scale=1">\n')
    # The parts run …<style>…css…</style>… — close the head where the CSS ends.
    marker = "</style>"
    i = html.index(marker) + len(marker)
    return head + html[:i] + "\n</head>\n<body>\n" + html[i:] + "\n</body>\n</html>\n"

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--target", choices=["web", "artifact", "standalone", "both"],
                    default="both",
                    help="web: dist/index.html, a complete document that fetches "
                         "its demand file (demand.<hash>.json) alongside it. "
                         "artifact: dist/artifact.html, "
                         "body-only for the Artifact tool. standalone: "
                         "dist/standalone.html, one complete file with the demand data "
                         "inlined — for previewing, emailing or opening offline, where "
                         "there is no sibling file to fetch.")
    args = ap.parse_args()
    html = build(defer_demand=False)
    # A truncated publish once shipped a dead artifact. Never again silently.
    for marker in ('id="net"', 'id="geo"', 'id="cfg"', 'id="fleet"',
                   "function drawMap", "function exportState", "function build("):
        if marker not in html:
            sys.exit(f"build: output is missing {marker} — refusing to write a broken page")
    # index.html, not planner.html: Workers serves ./dist at the site root,
    # so the page has to be the directory index.
    (ROOT / "dist").mkdir(exist_ok=True)
    targets = []
    if args.target in ("web", "both"):
        # the web page fetches the demand file after first paint
        web = build(defer_demand=True)
        # A truncated web page shipped once. Check the parts that make the
        # deferred build different, not just the ones the artifact shares.
        for marker in ('id="net"', "function build(", "demandUrl", "function loadDemand"):
            if marker not in web:
                sys.exit(f"build: web output is missing {marker}")
        if '"demand"' in web.split("</script>")[0]:
            sys.exit("build: web output still inlines the demand data")
        # Social previews need an absolute URL to a real image — a data URI is
        # not fetchable by the crawler, and a relative path is not resolved by
        # most of them. So the file is copied out and the URL is built from the
        # configured site address.
        shutil.copyfile(ROOT / "src/assets/og.png", ROOT / "dist" / "og.png")
        name, text = demand_file()
        for old in (ROOT / "dist").glob("demand*.json"):     # last build's, under its old name
            old.unlink()
        (ROOT / "dist" / name).write_text(text, encoding="utf-8")
        name, text = coast_file()
        for old in (ROOT / "dist").glob("coast*.json"):
            old.unlink()
        (ROOT / "dist" / name).write_text(text, encoding="utf-8")
        write_layouts(ROOT / "dist")
        targets.append(("dist/index.html", inject_site_urls(wrap_standalone(web))))
    if args.target in ("artifact", "both"):
        targets.append(("dist/artifact.html", html))
    if args.target == "standalone":
        # A complete document AND self-contained. The web build splits the demand
        # data out to halve the critical path, which is right for a served site
        # and wrong for a single file someone opens on its own — it 404s looking
        # for a sibling that is not there.
        targets.append(("dist/standalone.html", wrap_standalone(html)))

    for rel, text in targets:
        if rel.endswith("index.html") and "charset" not in text[:400]:
            sys.exit("build: the standalone page has no charset in its head — refusing "
                     "to write a document a web server would serve mis-decoded")
        dest = ROOT / rel
        # Write via a temp file and rename, so a reader (verify.py's browser) can
        # never open a half-written 760KB document and fail confusingly.
        tmp = dest.with_suffix(".html.tmp")
        tmp.write_text(text, encoding="utf-8")
        tmp.replace(dest)
        print(f"built {rel} — {len(text.encode('utf-8')):,} bytes")

if __name__ == "__main__":
    main()
