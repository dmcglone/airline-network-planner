/* ---------- livery ----------
   The airline's colours, paint layout and tail mark. They are part of the
   airline, so they live in state and travel wherever the airline does: undo,
   Save to file, Share links. Defaults are configuration (config.json
   brand.livery, and each starter's own).

   The first colour drives everything: the fin, the airline name, the planes on
   the map, the flight bars on the timeline, and the app's accent. The second,
   if there is one, is trim: stripes on the aircraft and the mark on the tail.
   The semantic colours (ok, warn, bad) never change, because they mean
   something.

   An aircraft wears the colours exactly as picked, in either theme, because it
   is white and outlined. Everywhere else they are text and marks on the page.

   An aircraft type can be painted differently from the rest. `types` holds what
   differs and nothing else, so whatever a type leaves alone follows the airline.

   Any colour can be picked, so each is turned into tones that stay readable:
   a light-mode tone at least as readable on white as the planner's original
   orange (3.8:1), a dark-mode tone at 4.5:1 on the dark surface, an ink for
   text and marks on it, and a soft tint. Only lightness moves; the hue is the
   player's. */

const LIVERY_PALETTE = [
  // name, light tone, dark tone. Amber is the planner's original accent, kept
  // exact so an airline that never touches its livery looks as it always did.
  ["Amber",   "#C56A12", "#E8971F"], ["Navy",  "#1F4E8C", "#7FA7E0"],
  ["Teal",    "#0F766E", "#4FC1B5"], ["Crimson", "#B3261E", "#F07A70"],
  ["Pine",    "#2F6B3A", "#7CC48A"], ["Plum",  "#6B3F8C", "#B58CD9"],
  ["Steel",   "#4A5A6A", "#9FB0BF"], ["Sky",   "#0B7BC0", "#5BB6EE"]
];
const LIVERY_MARKS = ["band", "stripes", "chevron", "wave", "sun", "bird", "disc", "star", "code", "logo"];
// Paint layouts. "classic" is a cheatline and is what an airline has until it picks one.
const LIVERY_SCHEMES = ["classic", "billboard", "sweep", "dipped", "solid", "retro", "ribbon", "split", "keel", "fade"];
// Parts that can have a colour of their own. Left alone, each follows the layout.
const LIVERY_PARTS = ["body", "belly", "tail", "engines", "winglets", "name"];
// Marks that run from one edge of the fin to the other, so they only move up and down.
const EDGE_MARKS = ["band", "stripes", "wave"];
const CABIN_CLOTH = "#33475B";                   // the seats, until an airline picks a colour for them
const LIVERY_DEFAULT = {color: "#C56A12", mark: "band"};
const LOGO_MAX = 24000;                           // characters of data URL, about 17 KB of PNG
const LOGO_RE = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;

/* -- colour arithmetic -- */
const lvRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lvHex = c => "#" + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0"))
  .join("").toUpperCase();
function lvLum(c){
  const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const lvContrast = (a, b) => { const x = lvLum(a), y = lvLum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function lvHsl([r, g, b]){
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if(mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function lvFromHsl(h, s, l){
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
/* Move lightness one step at a time until the colour reads on `bg`. */
function lvTone(hex, bg, min, dir){
  const B = lvRgb(bg); let c = lvRgb(hex);
  const [h, s] = lvHsl(c); let l = lvHsl(c)[2], n = 0;
  while(lvContrast(c, B) < min && n < 100){ l = Math.max(0, Math.min(1, l + dir * 0.01)); c = lvFromHsl(h, s, l); n++; }
  return {hex: lvHex(c), moved: n > 0};
}
const lvMix = (a, b, t) => lvHex(lvRgb(a).map((v, i) => v * t + lvRgb(b)[i] * (1 - t)));
const lvInk = hex => lvContrast(lvRgb(hex), [255, 255, 255]) >= lvContrast(lvRgb(hex), [26, 18, 6]) ? "#FFFFFF" : "#1A1206";

function liveryTones(hex){
  const pal = LIVERY_PALETTE.find(p => p[1] === hex);
  if(pal && pal[0] === "Amber")
    return {light: "#C56A12", dark: "#E8971F", lightInk: "#FFFFFF", darkInk: "#1A1206",
            lightSoft: "#FBEEDF", darkSoft: "#2A2113", darkened: false};
  const L = lvTone(hex, "#FFFFFF", 3.8, -1);
  const D = pal ? {hex: pal[2]} : lvTone(hex, "#131C25", 4.5, +1);
  return {light: L.hex, dark: D.hex, lightInk: lvInk(L.hex), darkInk: lvInk(D.hex),
          lightSoft: lvMix(L.hex, "#FFFFFF", 0.12), darkSoft: lvMix(D.hex, "#131C25", 0.18),
          darkened: L.moved};
}
/* A hue close to the planner's red for problems or amber for warnings. */
function liveryClash(hex){
  const [h, s] = lvHsl(lvRgb(hex));
  if(s < 0.35) return "";
  const near = t => Math.min(Math.abs(h - t), 360 - Math.abs(h - t)) < 16;
  return near(4) ? "red the planner uses for problems" : near(38) ? "amber the planner uses for warnings" : "";
}

/* The cabin's lighting scenes: the strip along the ceiling, the strip above the
   windows, and how bright they are, in per cent. `out` is what is usually outside
   at that point in a flight. An airline keeps only what it has changed. */
const CABIN_LIGHTS = [
  {id:"boarding", name:"Boarding", ceil:"#FFF7EC", wall:"#FFFFFF", level:100, out:"day"},
  {id:"cruise",   name:"Cruise",   ceil:"#FFF0DC", wall:"#9CC4FF", level:70,  out:"day"},
  {id:"meal",     name:"Meal",     ceil:"#FFD9A8", wall:"#FFB066", level:60,  out:"evening"},
  {id:"sunset",   name:"Sunset",   ceil:"#FF9CB4", wall:"#FF7A38", level:55,  out:"evening"},
  {id:"night",    name:"Night",    ceil:"#3A55E0", wall:"#6A48E8", level:30,  out:"night"},
  {id:"waking",   name:"Waking",   ceil:"#FFE3D0", wall:"#FF9EC0", level:75,  out:"evening"}
];
/* One scene as this airline has it. */
function cabinLight(lv, id){
  const x = CABIN_LIGHTS.find(s => s.id === (id || lv.light)) || CABIN_LIGHTS[0];
  return Object.assign({}, x, lv.lights && lv.lights[x.id]);
}

/* The livery as stored, made safe. A shared link or an opened file is somebody
   else's data, so anything that is not one of ours is dropped: a colour must be
   #RRGGBB, a mark and a layout must be known, a logo must be a PNG data URL
   under the cap. The first layout is left unsaid, so an airline that never
   picks one is stored as it always was. Where the name and the mark sit are
   fractions of the room they have, held to that room, so one design fits every
   airframe and nothing a link says can push them off it. */
const lvAt = (v, lo, hi) => {                      // {x, y, s}: along, down, size
  if(!v || typeof v !== "object" || !["x", "y", "s"].every(k => Number.isFinite(v[k]))) return undefined;
  const n = (k, a, b, d) => +lvNum(v[k], a, b, d).toFixed(3);
  return {x: n("x", lo, 1, 0), y: n("y", lo, 1, 0), s: n("s", 0.5, hi, 1)};
};
const lvIsHex = c => typeof c === "string" && /^#[0-9A-Fa-f]{6}$/.test(c);
/* What goes on the outside, made safe. For one type, null says plain where the
   airline is not: no second colour, or a part as the layout has it. The first
   layout is worth saying there too. */
function paintClean(raw, oneType){
  const p = {}, colour = c => lvIsHex(c) ? c.toUpperCase() : oneType && c === null ? null : undefined;
  if(!raw || typeof raw !== "object") return p;
  if(lvIsHex(raw.color)) p.color = raw.color.toUpperCase();
  const two = colour(raw.color2); if(two !== undefined) p.color2 = two;
  if(LIVERY_SCHEMES.indexOf(raw.scheme) > (oneType ? -1 : 0)) p.scheme = raw.scheme;
  if(LIVERY_MARKS.includes(raw.mark)) p.mark = raw.mark;
  if(raw.parts && typeof raw.parts === "object"){
    const q = {};
    for(const k of LIVERY_PARTS){ const c = own(raw.parts, k) ? colour(raw.parts[k]) : undefined; if(c !== undefined) q[k] = c; }
    if(Object.keys(q).length) p.parts = q;
  }
  const na = lvAt(raw.nameAt, 0, 2.6), ma = lvAt(raw.markAt, -1, 1.6);
  if(na) p.nameAt = na;
  if(ma) p.markAt = ma;
  return p;
}
function liveryOf(st){
  const raw = (st && st.livery && typeof st.livery === "object") ? st.livery : {}, P = paintClean(raw);
  const L = {color: P.color || LIVERY_DEFAULT.color, mark: P.mark || LIVERY_DEFAULT.mark};
  if(P.color2) L.color2 = P.color2;
  if(lvIsHex(raw.cabin)) L.cabin = raw.cabin.toUpperCase();
  if(P.scheme) L.scheme = P.scheme;
  if(P.parts) L.parts = P.parts;
  if(CABIN_LIGHTS.some((x, i) => i && x.id === raw.light)) L.light = raw.light;
  if(raw.lights && typeof raw.lights === "object"){
    const all = {};
    for(const x of CABIN_LIGHTS){ const r = Object.prototype.hasOwnProperty.call(raw.lights, x.id) && raw.lights[x.id], e = {}; if(!r || typeof r !== "object") continue;
      for(const k of ["ceil", "wall"]) if(typeof r[k] === "string" && /^#[0-9A-Fa-f]{6}$/.test(r[k]) && r[k].toUpperCase() !== x[k]) e[k] = r[k].toUpperCase();
      if(Number.isFinite(r.level)){ const v = Math.max(10, Math.min(120, Math.round(r.level))); if(v !== x.level) e.level = v; }
      if(Object.keys(e).length) all[x.id] = e; }
    if(Object.keys(all).length) L.lights = all;
  }
  if(P.nameAt) L.nameAt = P.nameAt;
  if(P.markAt) L.markAt = P.markAt;
  if(typeof raw.logo === "string" && raw.logo.length <= LOGO_MAX && LOGO_RE.test(raw.logo)) L.logo = raw.logo;
  if(L.mark === "logo" && !L.logo) L.mark = LIVERY_DEFAULT.mark;
  // only types the airline has, so paint goes when its type does
  if(raw.types && typeof raw.types === "object" && st && Array.isArray(st.fleet)){
    const all = {};
    for(const f of st.fleet){
      if(!f || !isTypeCode(f.t) || !own(raw.types, f.t)) continue;
      const p = paintClean(raw.types[f.t], true); if(p.mark === "logo" && !L.logo) delete p.mark;
      if(Object.keys(p).length) all[f.t] = p;
    }
    if(Object.keys(all).length) L.types = all;
  }
  return L;
}

/* -- one type's paint --
   The airline's livery with what the type changes laid over it. Asked for by
   every aircraft drawn, so it is worked out once for each livery: a change to
   the livery is always a new object. */
function paintOver(L, p){
  const out = Object.assign({}, L, p); delete out.types;
  if(p && p.parts){ out.parts = Object.assign({}, L.parts, p.parts);
    for(const k in out.parts) if(!out.parts[k]) delete out.parts[k];
    if(!Object.keys(out.parts).length) delete out.parts; }
  if(!out.color2) delete out.color2;
  return out;
}
let lvMade = {of: null};
function liveryFor(t){
  if(lvMade.of !== state.livery || !lvMade.all) lvMade = {of: state.livery, all: liveryOf(state), by: new Map()};
  const {all, by} = lvMade; if(!by.has(t)) by.set(t, paintOver(all, all.types && own(all.types, t) ? all.types[t] : null));
  return by.get(t);
}
/* The livery after a change to the airline's paint, or to one type's. A type
   given what the airline has goes back to following it. `null` is plain,
   `undefined` puts a thing back, and no patch at all puts the whole type back. */
function liveryWith(t, patch, from){
  const L = Object.assign({}, from || liveryOf(state)), tidy = o => { for(const k of Object.keys(o)) if(o[k] === undefined || o[k] === null) delete o[k]; return o; };
  if(!t){ const parts = patch.parts && tidy(Object.assign({}, L.parts, patch.parts));
    return tidy(Object.assign(L, patch, patch.parts && {parts: Object.keys(parts).length ? parts : undefined})); }
  const mine = patch ? Object.assign({}, L.types && L.types[t]) : {}, set = (o, k, v, theirs) => {
    if(v === undefined || JSON.stringify(v) === JSON.stringify(theirs === undefined ? null : theirs)) delete o[k]; else o[k] = v; };
  for(const k in patch || {}){
    if(k === "parts"){ mine.parts = Object.assign({}, mine.parts); for(const x in patch.parts) set(mine.parts, x, patch.parts[x], (L.parts || {})[x]); if(!Object.keys(mine.parts).length) delete mine.parts; }
    else set(mine, k, patch[k], k === "scheme" ? L.scheme || LIVERY_SCHEMES[0] : L[k]);
  }
  const all = Object.assign({}, L.types); if(Object.keys(mine).length) all[t] = mine; else delete all[t];
  L.types = Object.keys(all).length ? all : undefined;
  return tidy(L);
}
/* A painted type's number, for the fins and flight bars that wear its colours.
   0 is a type in the airline's own. */
const lvSlot = t => { liveryFor(t); return Object.keys(lvMade.all.types || {}).indexOf(t) + 1; };
const lvClass = t => { const n = lvSlot(t); return n ? ` lvt${n}` : ""; };

/* -- the fin --
   A swept trapezoid. Marks are centred on its centroid (12.7, 13.6) and sized
   to its width there, about 12 units. Centring on the bounding box put them
   high and to the right. The marks that run edge to edge (band, stripes, sun,
   wave) are drawn past the fin and clipped to it. A mark takes the second
   colour when there is one, and otherwise an ink that reads on the first. */
const FIN_PATH = "M4 22 L10 2 L16 2 L21 22 Z";
// on the page once however many fins wear it, since it is by far the longest thing in a livery
const logoImage = (src, id) => `<image${id ? ` id="${id}"` : ""} href="${src}" x="5" y="4.5" width="15.5" height="17" preserveAspectRatio="xMidYMid meet"/>`;
function finMark(L, code){
  const c = "var(--mark, var(--trim, var(--livery-ink)))", ink = "fill:" + c;
  switch(L.mark){
    case "band":    return `<rect x="-4" y="12" width="34" height="3.2" style="${ink}"/>`;
    case "stripes": return `<path d="M-4 21.4 L30 9.2 L30 12.4 L-4 24.6 Z M-4 15.6 L30 3.4 L30 5.2 L-4 17.4 Z" style="${ink}"/>`;
    case "chevron": return `<path d="M9.3 16.4 L12.7 11.2 L16.1 16.4" style="fill:none;stroke:${c};`
                         + `stroke-width:2.2;stroke-linejoin:round;stroke-linecap:round"/>`;
    case "wave":    return `<path d="M-4 17.2 C2 11.4 8 19.4 13.4 14.8 C17.6 11.2 22 12.6 30 7.6 L30 44 L-4 44 Z" style="${ink}"/>`;
    case "sun":     return `<circle cx="12.7" cy="21.6" r="5.6" style="${ink}"/>`
                         + `<circle cx="12.7" cy="21.6" r="8.8" style="fill:none;stroke:${c};stroke-width:1.5"/>`;
    case "bird":    return `<path d="M6.6 11.7 C9.2 10.9 11.2 11.9 12.4 14.1 C13.4 10.9 15.8 9.1 19.2 9.2 `
                         + `C16.6 10.8 14.9 13.6 13.6 17.8 C12.1 14.4 9.8 12.4 6.6 11.7 Z" style="${ink}"/>`;
    case "disc":    return `<circle cx="12.7" cy="13.6" r="3.3" style="${ink}"/>`;
    case "star":    return `<path d="M12.7 9.4 L13.7 12.2 L16.7 12.3 L14.3 14.1 L15.2 17 L12.7 15.3 L10.2 17 `
                         + `L11.1 14.1 L8.7 12.3 L11.7 12.2 Z" style="${ink}"/>`;
    case "code":    return `<text x="12.7" y="16.1" text-anchor="middle" style="${ink};font:700 7px var(--disp)">`
                         + `${esc(code || "")}</text>`;
    case "logo":    return !L.logo ? "" : state.livery && L.logo === state.livery.logo ? `<use href="#liveryLogo"/>` : logoImage(L.logo);
  }
  return "";
}
/* One fin for the airline and one for each type with paint of its own, defined
   once; everything else points at them. */
const finUse = (px, t) => `<svg class="fin${t ? lvClass(t) : ""}" width="${px}" height="${px}" viewBox="0 0 24 24" aria-hidden="true">`
  + `<use href="#liveryFin${t && lvSlot(t) || ""}"/></svg>`;
/* A fin drawn whole, for showing marks other than the current one. */
let lvClipN = 0;
function finInline(L, code, px, t){
  const id = "lvc" + (++lvClipN);
  return `<svg class="fin${t ? lvClass(t) : ""}" width="${px}" height="${px}" viewBox="0 0 24 24" aria-hidden="true">`
    + `<defs><clipPath id="${id}"><path d="${FIN_PATH}"/></clipPath></defs>`
    + `<path d="${FIN_PATH}" style="fill:var(--fin, var(--livery))"/><g clip-path="url(#${id})">${finMark(L, code)}</g></svg>`;
}

/* -- the tail, side on --
   An airliner's fin, nose to the left: a leading edge swept back from a curved
   fillet, a short tip, a trailing edge leaning aft and the rudder hinge. Root
   chord about 1.2 times the height, the A320's proportion. The mark sits where
   the fin is widest, scaled to its width there. */
const TAIL_PATH = "M2 24 C7 23.6 9.6 19.4 11.2 15.6 L20.6 1 L29.4 1 L27.4 24 Z";
function tailMark(L){
  const a = L.markAt || {x: 0, y: 0, s: 1}, edge = EDGE_MARKS.includes(L.mark);
  return `translate(${(20.8 + (edge ? 0 : a.x*5)).toFixed(2)} ${(12.6 + a.y*8).toFixed(2)}) scale(${(1.15*(edge ? 1 : a.s)).toFixed(3)}) translate(-12.7 -13.6)`;
}

/* -- the aircraft, side on --
   Drawn from the type's own numbers. Cabin length and seats abreast give the
   fuselage, and the exits the seatmap uses put the doors and over-wing exits
   where they are. The rest follows published drawings of the A320, E175 and
   ERJ-145, as fractions of fuselage depth: nose and tail cone length, fin
   height, wing, engine and gear positions, ground clearance. A geometry with
   engines "rear" (ERJ-145, CRJ) gets them on the rear fuselage under a T-tail;
   every other type hangs them under the wing. The airframe is white in either
   theme, and the paint goes on top of it. */
// A user-added type's geometry can arrive in somebody else's shared link, and
// these numbers go into markup: make them numbers first. With a string, "+"
// would concatenate and carry the string into the SVG.
const lvNum = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
/* The airframe's overall size, in inches. The hangar draws types to scale with
   each other by these. */
function sideDims(f){
  const g = (f && f.geom) || {};
  const ab = lvNum(g.abreast && g.abreast.Y, 1, 10, 6);
  const D = ab >= 5 ? 156 : ab >= 4 ? 118 : 92;          // fuselage depth
  const rear = g.engines === "rear", regional = D < 140;
  const cab = lvNum(g.cabinLength, 200, 3000, 1000);
  const Ln = D * (rear ? 1.7 : regional ? 1.2 : 1.05);   // nose ahead of the cabin
  const Lt = D * (rear ? 3.9 : regional ? 2.4 : 1.5);    // tail cone behind it
  return {g, D, rear, regional, cab, Ln, Lt, L: Ln + cab + Lt};
}
/* -- the paint --
   How the colours lie on the body. Each layout returns what goes on the
   fuselage, inside its outline, in body coordinates: crown at 0, belly at D,
   `tf` where the fin meets the crown. The second colour is the trim; without
   one the trim takes the first, so a one-colour livery needs no special case. */
function paintBody(scheme, two, D, L, Ln, tf, cutX, fade){
  const r1 = v => +v.toFixed(1), w = r1(L + 4);
  const line = (y, h, cls) => `<rect x="${r1(Ln * 0.55)}" y="${r1(D * y)}" width="${r1(tf - Ln * 0.55)}" height="${r1(D * h)}" class="${cls}"/>`;
  const belly = `<rect x="-2" y="${r1(D * 0.66)}" width="${w}" height="${r1(D * 0.4)}" class="pl-under" data-part="belly"/>`;
  // the tail colour runs down the body the way the fin's leading edge points
  const tail = (reach, bow) => `M${r1(tf)} -2 C${r1(tf - D * bow)} ${r1(D * 0.45)} ${r1(tf - D * reach * 0.6)} ${r1(D * 0.86)} ${r1(tf - D * reach)} ${r1(D + 2)}`;
  const shut = ` L${w} ${r1(D + 2)} L${w} -2 Z`;
  switch(scheme){
    case "billboard": return belly + `<path d="${tail(0.8, 0.2)}${shut}" class="pl-tail" data-part="tail"/>`
      + (two ? `<path d="${tail(0.8, 0.2)}" transform="translate(${r1(-D * 0.1)} 0)" class="pl-trimline" style="stroke-width:${r1(D * 0.09)}"/>` : "");
    case "sweep": return belly
      + `<path d="${tail(3.4, 0.5)}" transform="translate(${r1(-D * 0.62)} 0)" class="pl-trimline" style="stroke-width:${r1(D * 0.05)}"/>`
      + `<path d="${tail(3.4, 0.5)}" transform="translate(${r1(-D * 0.32)} 0)" class="pl-trimline" style="stroke-width:${r1(D * 0.15)}"/>`
      + `<path d="${tail(3.4, 0.5)}${shut}" class="pl-livery"/>`;
    case "dipped": {
      const edge = `M-2 ${r1(D * 0.7)} C${r1(Ln * 1.4)} ${r1(D * 0.56)} ${r1(tf - D * 3.4)} ${r1(D * 0.66)} ${r1(tf - D * 1.5)} ${r1(D * 0.5)}`
        + ` C${r1(tf - D * 0.7)} ${r1(D * 0.4)} ${r1(tf - D * 0.15)} ${r1(D * 0.2)} ${r1(tf + D * 0.1)} -2`;
      return `<path d="${edge} L${w} -2 L${w} ${r1(D + 2)} L-2 ${r1(D + 2)} Z" class="pl-livery"/>`
        + (two ? `<path d="${edge}" class="pl-trimline" style="stroke-width:${r1(D * 0.06)}"/>` : "");
    }
    // three stripes the length of the body, turning up into the fin
    case "retro": return belly + [["pl-stripe", 0.5, 0.075, 0], ["pl-trimline", 0.6, 0.055, 0.34], ["pl-stripe", 0.685, 0.04, 0.62]].map(([c, y, h, b]) =>
      `<path d="M-2 ${r1(D * y)} L${r1(tf - D * 2)} ${r1(D * y)} C${r1(tf - D * (0.9 - b * 0.5))} ${r1(D * y)} ${r1(tf - D * (0.3 - b))} ${r1(D * (y - 0.14))} ${r1(tf + D * (0.2 + b))} ${r1(-D * 0.08)}"`
      + ` class="${c}" style="stroke-width:${r1(D * h)}"/>`).join("");
    // a broad band that dips under the wing and climbs to the fin
    case "ribbon": {
      const up = `M-2 ${r1(D * 0.8)} C${r1(Ln * 1.3)} ${r1(D * 0.98)} ${r1(L * 0.27)} ${D} ${r1(L * 0.42)} ${r1(D * 0.74)} S${r1(tf - D * 1.7)} ${r1(D * 0.26)} ${r1(tf - D * 0.2)} -2`;
      return belly + `<path d="${up} L${w} -2 L${w} ${r1(D * 0.62)} C${r1(tf - D * 0.3)} ${r1(D * 0.4)} ${r1(L * 0.68)} ${r1(D * 0.56)} ${r1(L * 0.52)} ${r1(D * 0.86)} S${r1(Ln * 1.2)} ${r1(D * 1.12)} -2 ${r1(D * 0.94)} Z" class="pl-livery"/>`
        + `<path d="${up}" class="pl-trimline" style="stroke-width:${r1(D * 0.05)}"/>`;
    }
    // two halves, cut on the slant of the fin
    case "split": { const cut = `M${r1(cutX)} -2 L${r1(cutX - D * 0.75)} ${r1(D + 2)}`;
      return belly + `<path d="${cut}${shut}" class="pl-livery"/><path d="${cut}" transform="translate(${r1(-D * 0.12)} 0)" class="pl-trimline" style="stroke-width:${r1(D * 0.09)}"/>`; }
    // the underside, from nose to tail
    case "keel": return `<rect x="-2" y="${r1(D * 0.6)}" width="${w}" height="${r1(D * 0.45)}" class="pl-keel" data-part="belly"/>`
      + (two ? `<rect x="-2" y="${r1(D * 0.565)}" width="${w}" height="${r1(D * 0.04)}" class="pl-trim"/>` : "");
    // the tail's colour, thinning out toward the wing
    case "fade": return belly + `<rect x="-2" y="-2" width="${w}" height="${r1(D + 4)}" style="fill:url(#${fade})"/>`;
    case "solid": return `<rect x="-2" y="-2" width="${w}" height="${r1(D + 4)}" class="pl-cover" data-part="body"/>`
      + (two ? line(0.5, 0.05, "pl-trim") : "");
  }
  return belly + line(0.48, 0.045, "pl-livery") + (two ? line(0.545, 0.025, "pl-trim") : "")
    + `<path d="${tail(0.8, 0.2)}${shut}" class="pl-tail" data-part="tail"/>`;
}
/* How wide a name draws in the display face, in ems, from Barlow Condensed's own
   letter widths rounded up. It sizes the name to the space it has. A script the
   face does not carry falls back to a wider one, so those are counted wide. */
const lvTextEm = s => [...s].reduce((a, ch) => { const n = ch.codePointAt(0);
  return a + (n > 0x2E80 ? 1.05 : n > 0x24F ? 0.75 : /[@%]/.test(ch) ? 0.79 : /[Wm]/.test(ch) ? 0.71 : /[Mw&#]/.test(ch) ? 0.64
    : /[ilIjtf1.,:;'`!| ]/.test(ch) ? 0.31 : /[A-Z0-9]/.test(ch) ? 0.52 : 0.47); }, 0);

/* The type in its own paint, whose colours, fin and fade go with the drawing.
   `opt.airline` paints it as the airline instead, `opt.livery` in any other
   livery, and `opt.scheme` in another layout. `opt.flying` puts the wheels up. */
function liverySideView(f, px, opt){
  const {g, D, rear, regional, cab, Ln, Lt, L} = sideDims(f), num = lvNum;
  const lv = (opt && opt.livery) || (opt && opt.airline ? paintOver(liveryOf(state)) : liveryFor(f && f.t)), scheme = (opt && opt.scheme) || lv.scheme || "classic", two = !!lv.color2;
  const solid = scheme === "solid", part = lv.parts || {};
  const dark = part.body ? lvLum(lvRgb(part.body)) < 0.3 : solid;      // lines on the body are light on a dark one
  const r1 = v => +v.toFixed(1), P = (x, y) => `${r1(x)} ${r1(y)}`;
  const finH = D * (rear ? 1.55 : regional ? 1.9 : 1.5);
  const up = !!(opt && opt.flying), ground = D * (up ? (rear ? 1.1 : 1.46) : rear ? 1.36 : regional ? 1.42 : 1.5);
  const tt = D * 0.32;                                   // the tail tip's height on the body

  // fuselage: crown, tail cone tapering to a small rounded tip, belly sweeping
  // up, chin, and a radome that falls away from the windscreen (more pointed on
  // the regional jets)
  const xb = L - Lt - D * 1.1, pt = rear || regional, ny = D * (pt ? 0.56 : 0.6);
  const body = `M${r1(Ln)} 0 L${r1(L - Lt * 0.55)} 0 C${r1(L - Lt * 0.25)} 0 ${r1(L - Lt * 0.05)} ${r1(tt - D * 0.12)} ${r1(L - D * 0.05)} ${r1(tt - D * 0.05)}`
    + ` Q${r1(L)} ${r1(tt)} ${r1(L - D * 0.05)} ${r1(tt + D * 0.05)}`
    + ` C${r1(L - (L - xb) * 0.18)} ${r1(tt + D * 0.3)} ${r1(xb + (L - xb) * 0.45)} ${r1(D)} ${r1(xb)} ${r1(D)}`
    + ` L${r1(Ln * 0.75)} ${r1(D)} C${r1(Ln * (pt ? 0.42 : 0.3))} ${r1(D)} ${r1(Ln * (pt ? 0.07 : 0))} ${r1(D * (pt ? 0.84 : 0.9))} 0 ${r1(ny)}`
    + ` C${r1(Ln * (pt ? 0.12 : 0))} ${r1(D * (pt ? 0.32 : 0.36))} ${r1(Ln * (pt ? 0.5 : 0.3))} ${r1(D * (pt ? 0.02 : 0.05))} ${r1(Ln)} 0 Z`;

  // the fin, placed by its trailing edge root; s is inches per tail-frame unit
  const s = finH / 23, xr = L - D * (rear ? 0.45 : 0.5);
  const fx = xr - 27.4 * s, fy = D * 0.05 - 24 * s;
  const tailFrom = fx + 2 * s + D * 0.2;                  // where the livery sweeps onto the body
  const cutX = rear ? Ln + cab * 0.84 : L * 0.57;         // where a split livery changes colour

  // doors and over-wing exits where the geometry has them; windows between
  const wy = D * 0.36, cut = [], det = [];
  let nameFrom = Ln + 20;                                 // the name starts behind the front door
  for(const e of (Array.isArray(g.exits) ? g.exits : [])){
    const over = e.type === "III" || e.type === "IV";
    const w = over ? 20 : e.type === "I" ? 26 : 32, h = over ? 34 : Math.min(72, D * 0.7);
    const x = Math.min(Ln + cab - w / 2 - 6, Math.max(Ln + w / 2 + 6, Ln + num(e.x, 0, 1, 0) * cab));
    cut.push([x - w / 2 - 8, x + w / 2 + 8]);
    if(!over && x < Ln + cab * 0.15) nameFrom = Math.max(nameFrom, x + w / 2 + 14);
    det.push(`<rect x="${r1(x - w / 2)}" y="${r1(over ? wy - h / 2 : D * 0.14)}" width="${w}" height="${r1(h)}" rx="${over ? 4 : 6}" class="pl-detail${dark || (scheme !== "keel" && scheme !== "retro" && x > tailFrom - D * 0.3) || (scheme === "split" && x > cutX) ? " on-paint" : ""}"/>`
      + `<rect x="${r1(x - 3.5)}" y="${r1(wy - 6)}" width="7" height="10" rx="3" class="pl-glass"/>`);
  }
  const win = [];
  for(let x = Ln + 30; x < Ln + cab - 24; x += 21)
    if(!cut.some(([a, b]) => x + 9 > a && x < b)) win.push(`<rect x="${r1(x)}" y="${r1(wy - 6)}" width="8.5" height="12.5" rx="4"/>`);

  // the airline's name: small above the windows, or across them on a billboard.
  // It stops short of the winglet. A name too long to be large goes above the
  // windows, because small letters with windows through them can't be read.
  const xw = L * (rear ? 0.42 : 0.3), k = rear ? 0.9 : 1, wx = v => xw + D * v * k;
  const name = String((opt && opt.name) || (state && state.brand) || "").trim(), em = lvTextEm(name) || 1;
  // Moved, it keeps to the same room: ahead of the winglet, or of the wing's root
  // once it is low enough to be behind the wing. A name too long for that short
  // stretch stays above the wing, however low it is dragged.
  let right = rear ? Ln + cab : wx(1.95); if(scheme === "split") right = Math.min(right, cutX - D * 0.2);
  const ahead = Math.min(right, xw + D * 0.1), fits = (ahead - nameFrom - D * 0.2) / em >= D * 0.12;
  const at = lv.nameAt && (fits ? lv.nameAt : Object.assign({}, lv.nameAt, {y: Math.min(lv.nameAt.y, 0.45)})), low = at && at.y > 0.45;
  const room = (low ? ahead : right) - nameFrom - D * 0.2;
  const big = scheme === "billboard" && room / em >= D * 0.45;
  const fs = Math.min(D * (big ? 0.78 : 0.3) * (at ? at.s : 1), D * 0.86, room / em), tall = fs * 0.35;
  const free = Math.max(0, room - em * fs - (big ? D * 0.1 : 0)), x0 = nameFrom + (big ? D * 0.1 : 0), y0 = D * 0.05 + tall, y1 = D * 0.88 - tall;
  const ty = at ? y0 + (y1 - y0) * at.y + tall : big ? D * 0.37 + tall : D * 0.285;
  const title = name && fs > D * 0.08
    ? `<text x="${r1(x0 + (at ? at.x * free : 0))}" y="${r1(ty)}" class="pl-title${solid && !part.body ? " on-paint" : ""}" data-part="name"`
      + ` data-free="${r1(free)}" data-drop="${r1(y1 - y0)}" data-y="${((ty - tall - y0) / Math.max(1, y1 - y0)).toFixed(3)}" style="font-size:${r1(fs)}px">${esc(name)}</text>` : "";

  const nx0 = x0 + (at ? at.x * free : 0), under = title && ty - tall * 2 < wy + 6 && ty > wy - 6 ? win.filter(w => { const x = parseFloat(w.slice(9)); return x + 8 > nx0 && x < nx0 + em * fs; }) : [];

  // The near wing, seen from the side: sweep carries the tip aft and dihedral
  // carries it up, so it lies across the body. Flap-track fairings show only
  // where they pass the trailing edge. Under-wing types get a winglet.
  const wing = `M${P(wx(0), D * 0.8)} L${P(wx(1.95), D * 0.52)} L${P(wx(2.3), D * 0.525)} L${P(wx(1.52), D * 0.86)}`
    + ` Q${P(wx(0.8), D * 0.97)} ${P(wx(0.12), D * 0.87)} Q${P(wx(-0.03), D * 0.84)} ${P(wx(0), D * 0.8)} Z`;
  const slat = `M${P(wx(0.1), D * 0.835)} L${P(wx(1.99), D * 0.535)}`;
  const flaps = [0.22, 0.5, 0.76].map(t => { const x = wx(1.52 + 0.78 * t), y = D * (0.86 - 0.335 * t);
    return `<path d="M${P(x - D * 0.3, y - D * 0.01)} Q${P(x, y + D * 0.1)} ${P(x + D * 0.17, y + D * 0.015)} L${P(x - D * 0.1, y - D * 0.06)} Z" class="pl-metal pl-edge"/>`; }).join("");
  const winglet = rear ? "" : `<path d="M${P(wx(1.93), D * 0.525)} C${P(wx(2.12), D * 0.5)} ${P(wx(2.2), D * 0.36)} ${P(wx(2.36), D * 0.02)}`
    + ` L${P(wx(2.47), D * 0.02)} C${P(wx(2.4), D * 0.3)} ${P(wx(2.38), D * 0.45)} ${P(wx(2.3), D * 0.53)} Z" class="${part.winglets ? "pl-winglet" : two ? "pl-trim" : "pl-livery"} pl-edge${solid ? " on-paint" : ""}" data-part="winglets"/>`;
  const underWing = x => D * (0.87 + 0.03 * Math.min(1, Math.max(0, (x - xw) / D)));
  const fairing = `M${P(xw - D * 0.25, D * 0.96)} Q${P(xw + D * 0.75, D * (rear ? 1.06 : 1.12))} ${P(xw + D * 1.8, D * 0.96)} Z`;
  const gear = (x, r, top) => `<rect x="${r1(x - D * 0.025)}" y="${r1(top)}" width="${r1(D * 0.05)}" height="${r1(ground - r - top)}" class="pl-metal"/>`
    + `<circle cx="${r1(x)}" cy="${r1(ground - r)}" r="${r1(r)}" class="pl-tyre"/><circle cx="${r1(x)}" cy="${r1(ground - r)}" r="${r1(r * 0.45)}" class="pl-metal"/>`;
  const xm = L * (rear ? 0.55 : 0.47);

  // engines: a nacelle in the livery, fattest just behind the intake and
  // tapering to the nozzle, with a metal lip, a dark intake and an exhaust cone
  const nacelle = (x0, cy, len, d) => {
    const cowl = `M${P(x0 + d * 0.06, cy - d * 0.42)}`
      + ` C${P(x0 + len * 0.25, cy - d * 0.53)} ${P(x0 + len * 0.55, cy - d * 0.52)} ${P(x0 + len * 0.84, cy - d * 0.34)}`
      + ` L${P(x0 + len, cy - d * 0.25)} L${P(x0 + len, cy + d * 0.25)} L${P(x0 + len * 0.84, cy + d * 0.34)}`
      + ` C${P(x0 + len * 0.55, cy + d * 0.52)} ${P(x0 + len * 0.25, cy + d * 0.53)} ${P(x0 + d * 0.06, cy + d * 0.42)}`
      + ` Q${P(x0 - d * 0.03, cy)} ${P(x0 + d * 0.06, cy - d * 0.42)} Z`;
    return `<path d="M${P(x0 + len, cy - d * 0.2)} L${P(x0 + len + d * 0.36, cy)} L${P(x0 + len, cy + d * 0.2)} Z" class="pl-metal pl-edge"/>`
      + `<path d="${cowl}" class="${part.engines ? "pl-engine" : solid && two ? "pl-trim" : "pl-livery"}" data-part="engines"/><path d="${cowl}" style="fill:url(#plShade)"/><path d="${cowl}" class="pl-edge" style="fill:none"/>`
      + `<path d="M${P(x0 + len * 0.62, cy - d * 0.46)} Q${P(x0 + len * 0.66, cy)} ${P(x0 + len * 0.62, cy + d * 0.46)}" class="pl-hinge"/>`
      + `<path d="M${P(x0 + d * 0.06, cy - d * 0.42)} Q${P(x0 - d * 0.03, cy)} ${P(x0 + d * 0.06, cy + d * 0.42)}`
      + ` L${P(x0 + d * 0.24, cy + d * 0.48)} L${P(x0 + d * 0.24, cy - d * 0.48)} Z" class="pl-metal pl-edge"/>`
      + `<ellipse cx="${r1(x0 + d * 0.04)}" cy="${r1(cy)}" rx="${r1(d * 0.05)}" ry="${r1(d * 0.34)}" class="pl-glass"/>`; };
  let engines;
  if(rear){
    const len = D * 1.25, d = D * 0.5, x0 = L - Lt * 0.78;
    engines = `<path d="M${P(x0 + len * 0.3, D * 0.3)} L${P(x0 + len * 0.8, D * 0.3)} L${P(x0 + len * 0.9, D * 0.46)} L${P(x0 + len * 0.25, D * 0.46)} Z" class="pl-belly pl-edge"/>`
      + nacelle(x0, D * 0.28, len, d);
  } else {
    // hung forward of the wing on a pylon that meets the wing's underside
    const len = D * 1.1, d = D * (regional ? 0.55 : 0.52), x0 = xw - D * 0.2, cy = D * 1.14;
    const pa = x0 + len * 0.3, pb = x0 + len * 0.92;
    engines = `<path d="M${P(pa, cy - d * 0.45)} L${P(pa + D * 0.15, underWing(pa + D * 0.15))}`
      + ` L${P(pb + D * 0.25, underWing(pb + D * 0.25))} L${P(pb, cy - d * 0.38)} Z" class="pl-belly pl-edge"/>`
      + nacelle(x0, cy, len, d);
  }
  // tail planes: swept back under the fin and short of the tail tip, or across
  // the top of the fin for a T-tail
  const stab = rear
    ? `M${P(fx + 16 * s, fy + 1.6 * s)} L${P(fx + 31 * s, fy + 0.2 * s)} L${P(fx + 32.5 * s, fy + 1.4 * s)} L${P(fx + 19 * s, fy + 3 * s)} Z`
    : `M${P(L - Lt * 0.92, tt + D * 0.12)} L${P(L - D * 0.42, tt - D * 0.03)} L${P(L - D * 0.32, tt + D * 0.03)} L${P(L - Lt * 0.5, tt + D * 0.17)} Z`;

  // the flight deck: a windscreen pane and two side windows
  const nx = v => Ln * (pt ? 0.1 + v * 0.98 : v);
  const deck = [[.29, .33, .4, .185, .485, .17, .455, .315], [.5, .31, .525, .165, .655, .145, .665, .295], [.705, .29, .695, .14, .79, .135, .84, .275]]
    .map(q => `M${P(nx(q[0]), D * q[1])} L${P(nx(q[2]), D * q[3])} L${P(nx(q[4]), D * q[5])} L${P(nx(q[6]), D * q[7])} Z`).join(" ");

  const n = ++lvClipN, id = "lvBody" + n;
  const top = fy - D * 0.12, vb = `${r1(-D * 0.06)} ${r1(top)} ${r1(L + D * 0.1)} ${r1(ground + D * 0.08 - top)}`;
  return `<svg class="sideview" viewBox="${vb}" width="${px}" style="${paintVars(lv)}" role="img" aria-label="${esc((f && f.t) || "Aircraft")} in ${opt && opt.livery ? "this" : "your"} livery">`
    + `<defs><clipPath id="${id}"><path d="${body}"/></clipPath><clipPath id="lvTailClip${n}"><path d="${TAIL_PATH}"/></clipPath>`
    +   `<symbol id="lvTail${n}" viewBox="0 0 32 24"><path d="${TAIL_PATH}" class="pl-tail"/>`
    +   `<g clip-path="url(#lvTailClip${n})"><g transform="${tailMark(lv)}">${finMark(lv, state && state.code)}</g><path d="M26.2 1 L21.6 24" class="pl-hinge"/></g>`
    +   `<path d="${TAIL_PATH}" class="pl-edge" style="fill:none"/></symbol>`
    +   (scheme === "fade" ? `<linearGradient id="lvFade${n}" x1="0" y1="0" x2="1" y2="0"><stop offset=".42" style="stop-color:var(--paint)" stop-opacity="0"/>`
        + `<stop offset=".62" style="stop-color:var(--paint)" stop-opacity=".3"/><stop offset=".86" style="stop-color:var(--paint)"/></linearGradient>` : "") + `</defs>`
    + (up ? "" : `<ellipse cx="${r1(L * 0.5)}" cy="${r1(ground)}" rx="${r1(L * 0.47)}" ry="${r1(D * 0.07)}" class="pl-shadow"/>`
      + gear(Ln * 1.1, D * 0.1, D * 0.9) + gear(xm, D * 0.15, D * 0.95))
    + `<path d="${fairing}" class="${scheme === "keel" ? "pl-keel" : solid && part.body ? "pl-cover" : "pl-under"} pl-edge" data-part="belly"/>`          // under the body, so only its bulge shows
    + `<use href="#lvTail${n}" x="${r1(fx)}" y="${r1(fy)}" width="${r1(32 * s)}" height="${r1(24 * s)}" data-part="tail" data-unit="${s.toFixed(3)}"/>`
    + `<path d="${body}" class="pl-fuselage" data-part="body"/>`
    + `<g clip-path="url(#${id})">${paintBody(scheme, two, D, L, Ln, tailFrom, cutX, "lvFade" + n)}`
    +   `<rect x="-2" y="0" width="${r1(L + 4)}" height="${r1(D)}" style="fill:url(#plShade)"/></g>`
    + `<path d="${body}" class="pl-edge" style="fill:none"/>`
    // the name goes over the windows, which then show through it faintly: at this
    // size, letters with dark windows punched through them can't be read
    + `<g class="pl-glass pl-win">${win.join("")}</g>${title}${under.length ? `<g class="pl-glass" opacity=".22">${under.join("")}</g>` : ""}${det.join("")}`
    + `<path d="${deck}" class="pl-glass"/>`
    + `<path d="${stab}" class="${solid ? "pl-cover" : "pl-fuselage"} pl-edge${dark ? " on-paint" : ""}" data-part="body"/>`
    + (rear ? "" : engines)                                       // under the wing, so the wing covers the pylon
    + flaps + `<path d="${wing}" class="pl-wing pl-edge"/><path d="${slat}" class="pl-hinge"/>` + winglet
    + (rear ? engines : "")
    + `</svg>`;
}
/* The colours an aircraft wears, as the stylesheet's paint names. Every one is
   said, so an aircraft with fewer than the page has does not borrow the page's:
   `initial` leaves the stylesheet to fall back to what the layout gives. */
function paintVars(L){
  const T = liveryTones(L.color);
  // Marks on the paint are white wherever white can be seen, as on real ones.
  // The name on a white body: the first colour, unless it is too pale to read
  // there and the second is not, as on a yellow airline lettered in black.
  const P = L.parts || {}, ink = c => lvContrast(lvRgb(c), [255, 255, 255]) >= 3 ? "#FFFFFF" : "#1A1206";
  let lettering = T.darkened && L.color2 && lvContrast(lvRgb(L.color2), [255, 255, 255]) >= 3.8 ? L.color2 : T.light;
  // On a painted body, whichever of the airline's colours can be read there.
  if(P.body) lettering = [L.color, L.color2].find(c => c && lvContrast(lvRgb(c), lvRgb(P.body)) >= 2.6) || ink(P.body);
  const v = {paint: L.color, "paint-ink": ink(L.color), "paint-text": P.name || lettering, trim: L.color2,
    "p-body": P.body, "body-ink": P.body && ink(P.body), "p-belly": P.belly || (P.body && lvMix(P.body, "#101820", 0.93)),
    "p-engines": P.engines, "p-winglets": P.winglets, "p-name": P.name, "p-tail": P.tail,
    mark: P.tail && (L.color2 && lvContrast(lvRgb(L.color2), lvRgb(P.tail)) >= 1.5 ? L.color2 : lvContrast(lvRgb(L.color), lvRgb(P.tail)) >= 2 ? L.color : ink(P.tail))};
  return Object.entries(v).map(([k, c]) => `--${k}:${c || "initial"}`).join(";");
}
/* Put the livery on the page: the tokens, the fins, the header. Called from
   applyBrand(), so boot, undo, opening a file and starters all get it. */
function applyLivery(){
  if(typeof state === "undefined" || !state) return;
  state.livery = liveryOf(state);
  const L = state.livery, types = Object.keys(L.types || {}).map(liveryFor), T = liveryTones(L.color);
  // The page's colours: tones that read on it, in each theme.
  const tones = (X, d) => { const t = liveryTones(X.color), p = X.parts && X.parts.tail, k = d ? "dark" : "light";
    return `--livery:${t[k]};--livery-ink:${t[k + "Ink"]};--fin:${p ? liveryTones(p)[k] : "initial"}`; };
  const accent = d => { const k = d ? "dark" : "light"; return `;--accent:${T[k]};--accent-ink:${T[k + "Ink"]};--accent-soft:${T[k + "Soft"]}`; };
  const always = X => { const t = liveryTones(X.color), p = X.parts && X.parts.tail; return `;${paintVars(X)};--livery-dark:${t.dark};--livery-dark-ink:${t.darkInk};--fin-dark:${p ? liveryTones(p).dark : "initial"}`; };
  const each = d => types.map((X, i) => ` .lvt${i + 1}{${tones(X, d)}${d ? "" : always(X)}}`), night = at => `${at}{${tones(L, 1)}${accent(1)}}` + each(1).map(r => at + r).join("");
  // html:root outranks the stylesheet's own :root rules wherever this lands.
  const css = `html:root{${tones(L)}${accent()}${always(L)}}` + each().join("")
    + `@media (prefers-color-scheme: dark){${night('html:root:not([data-theme="light"])')}}` + night('html:root[data-theme="dark"]');
  let st = document.getElementById("liveryCss");
  if(!st){ st = document.createElement("style"); st.id = "liveryCss"; document.head.appendChild(st); }
  st.textContent = css;
  const sp = document.getElementById("liverySprite");
  if(sp) sp.innerHTML = `<defs>${L.logo ? logoImage(L.logo, "liveryLogo") : ""}<clipPath id="liveryFinClip"><path d="${FIN_PATH}"/></clipPath>`
    + [L, ...types].map((X, i) => `<symbol id="liveryFin${i || ""}" viewBox="0 0 24 24"><path d="${FIN_PATH}" style="fill:var(--fin, var(--livery))"/>`
      + `<g clip-path="url(#liveryFinClip)">${finMark(X, state.code)}</g></symbol>`).join("")
    // light from above, for anything round: the body and the engines
    + `<linearGradient id="plShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".38"/>`
    + `<stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".6" stop-color="#0F1A24" stop-opacity="0"/>`
    + `<stop offset="1" stop-color="#0F1A24" stop-opacity=".26"/></linearGradient></defs>`;
  const hf = document.getElementById("brandFin");
  if(hf) hf.innerHTML = finUse(22);
}

/* A logo, from whatever image the player picks. It is drawn into a canvas and
   kept as a small PNG. An uploaded SVG is never put into the page as markup,
   because SVG can carry script; drawn through an image it cannot run. */
async function liveryLogoFrom(file){
  if(!file) throw new Error("No file chosen.");
  if(file.size > 4e6) throw new Error("That image is over 4 MB. Pick a smaller one.");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("That file isn't an image this browser can read.")); img.src = url; });
    const w0 = img.naturalWidth || 64, h0 = img.naturalHeight || 64;
    for(const px of [64, 48, 36]){
      const c = document.createElement("canvas"); c.width = c.height = px;
      const k = Math.min(px / w0, px / h0), w = w0 * k, h = h0 * k;
      c.getContext("2d").drawImage(img, (px - w) / 2, (px - h) / 2, w, h);
      const d = c.toDataURL("image/png");
      if(d.length <= LOGO_MAX && LOGO_RE.test(d)) return d;
    }
    throw new Error("That image is too detailed to keep small. Try a simpler logo.");
  } finally { URL.revokeObjectURL(url); }
}
