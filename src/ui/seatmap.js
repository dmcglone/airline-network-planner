/* ----- seatmap designer -----
   A top-down cabin layout for one fleet type at a time, drawn from the seat
   counts and the airframe geometry in state.fleet. Seat counts are the same
   numbers the Assumptions table edits; pitch and abreast live in `geom` and
   are edited only here.

   Changing a seat count or the kind of seat rebuilds, because both change what
   the revenue model carries and charges. Pitch, a seat's design and its screen
   do not: nothing outside this panel reads them, so those redraw it and save.

   The edges between cabins can be dragged. While one moves, the drawing and the
   numbers are of a trial cabin; the aircraft changes when it is let go.

   Violations are reported, never enforced. Same posture as validate.js — the
   tool says what is wrong with a cabin and leaves the decision alone. */

let smType = null;                       // which type is on the drawing board


// First has its own colour: the accent follows the airline's livery, and a cabin
// should not turn red because the airline did.
const SM_CABIN_FILL = {F:"var(--cabin-f)", PE:"var(--steel)", Y:"var(--ink-3)"};

function smFleet(){ return state.fleet.find(f=>f.t===smType) || state.fleet[0]; }

/* ---- the drawing ---- */

/* Seats sit either side of a single aisle. An odd cabin is 1-2 rather than
   2-1: the E145's single seat is on the left, which is how it is actually
   built, and floor() gives that without a special case. */
const smSplit = ab => [Math.floor(ab/2), ab - Math.floor(ab/2)];

/* Seat letters, from the left side. Six across is A to F. A narrower cabin keeps
   the letters that say where the seat is, so a window is A or F and an aisle C
   or D whatever the cabin: 2-2 is A C, D F and a pair of suites A, F. Five and
   three across run in order, as they do on an A220 and an ERJ. */
const SM_LETTERS = {6:"ABCDEF", 5:"ABCDE", 4:"ACDF", 3:"ABC", 2:"AF"};
const smLetter = (ab, i) => (SM_LETTERS[ab] || "ABCDEFGHJK")[i] || "";
/* Where a seat is, in words. `i` counts from the left window. */
function smPlace(ab, i){
  const [l] = smSplit(ab), win = i === 0 || i === ab-1, ais = i === l-1 || i === l;
  return win && ais ? "window and aisle" : win ? "window" : ais ? "aisle" : "middle";
}

/* Where the wing crosses the cabin. Overwing exits sit at the wing, so their
   mean locates it; without any, fall back to mid-cabin. */
function smWingAt(exits){
  const three = exits.filter(e => e.type === "III");
  if(!three.length) return 0.5;
  return three.reduce((a,e)=>a+e.x, 0)/three.length;
}

const SM_PX = 0.62;                                   // drawing units per inch of cabin
const SM_SEAT_W = 14, SM_GAP = 2.6, SM_AISLE = 16;
/* The body across, and the nose and tail drawn ahead of and behind the cabin. */
function smBody(ab){
  const h = ab*(SM_SEAT_W+SM_GAP) - SM_GAP + SM_AISLE + 20;
  return {h, nose: h*(ab <= 4 ? 0.95 : 0.72), tail: h*(ab <= 4 ? 1.5 : 1.05)};
}
/* How deep each kind of seat is, front of cushion to back of backrest, in
   inches. The rest of the pitch is drawn as what it is: legroom. */
const SM_DEPTH = {standard:21, recliner:27};

function smSvg(L, f){
  const PX = SM_PX, r1 = v => +v.toFixed(1);
  const maxAb = Math.max(...CABINS.map(c=>L.abreast[c]||0), 1);
  const B = smBody(maxAb), bodyH = B.h, hb = bodyH/2;
  const capLen = L.cabinLength*PX, wingSpan = 58;
  // Every type is drawn to ONE scale, set by the longest aircraft in the fleet.
  // Sizing each SVG to its own aircraft and letting the panel scale it down to
  // fit means the LONGEST aeroplane is shrunk the most, so a short type renders
  // with bigger seats than a long one. That is exactly backwards, and it makes
  // two types impossible to compare by eye.
  const lenOf = (cab, ab) => { const b = smBody(ab); return cab*PX + b.nose + b.tail; };
  const W = Math.max(lenOf(L.cabinLength, maxAb), ...state.fleet.map(x=>
    lenOf((x.geom&&x.geom.cabinLength)||0, Math.max(...Object.values(cabinAbreast(x.geom||{})), 1)))) + 12;
  const topPad = wingSpan + 6, H = bodyH + topPad*2;
  const cy = topPad + hb, x0 = 6 + B.nose, x1 = x0 + capLen;
  const top = cy - hb, bot = cy + hb;
  const yExit = top - 38, yRate = top - 29, yName = top - 17, yBand = top - 9;
  // The aisle is a feature of the fuselage, not of a cabin. Fix its position
  // from the widest cabin and let every other cabin sit inside that envelope --
  // otherwise a 1-2 First shifts the aisle relative to the 2-2 behind it, which
  // is not something an aeroplane can do.
  //
  // The nose points left, so the aircraft's left side is the BOTTOM of the
  // drawing: seat A, and the single seat of a 1-2.
  const [maxL, maxR] = smSplit(maxAb);
  const leftH  = maxL*(SM_SEAT_W+SM_GAP) - SM_GAP, rightH = maxR*(SM_SEAT_W+SM_GAP) - SM_GAP;
  const fTop = cy - (leftH + SM_AISLE + rightH)/2, fBot = cy + (leftH + SM_AISLE + rightH)/2;
  const aisleTop = fTop + rightH, aisleBot = aisleTop + SM_AISLE, aisleMid = (aisleTop + aisleBot)/2;
  const n = ++lvClipN, p = [], defs = [];
  const lv = liveryFor(f.t), solid = lv.scheme === "solid";
  const rear = !!(f.geom && f.geom.engines === "rear");

  // --- wings and engines, under the body. The wing is far longer than the
  // drawing is tall, so it fades out rather than ending somewhere it does not.
  const wx = x0 + smWingAt(L.exits)*capLen, chord = bodyH*1.2;
  for(const d of [-1, 1]){
    const y = cy + d*(hb-3), tip = cy + d*(hb+wingSpan+6);
    defs.push(`<linearGradient id="smWing${n}${d<0?"a":"b"}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${r1(y)}" y2="${r1(tip)}">`
      + `<stop offset="0" stop-color="var(--plane-wing)" stop-opacity=".6"/><stop offset=".35" stop-color="var(--plane-wing)" stop-opacity=".28"/>`
      + `<stop offset="1" stop-color="var(--plane-wing)" stop-opacity="0"/></linearGradient>`);
    p.push(`<path d="M${r1(wx-chord*0.62)} ${r1(y)} L${r1(wx-chord*0.62+(wingSpan+9)*0.85)} ${r1(tip)}`
      + ` L${r1(wx+chord*0.52)} ${r1(tip)} L${r1(wx+chord*0.5)} ${r1(y)} Z" fill="url(#smWing${n}${d<0?"a":"b"})"/>`);
    if(rear){                                          // ERJ and CRJ: a nacelle either side of the tail
      const ex = x1 + B.tail*0.02, ey = cy + d*(hb*0.86+9), el = B.tail*0.52;
      p.push(`<rect x="${r1(ex)}" y="${r1(ey-9)}" width="${r1(el)}" height="18" rx="8" class="pl-livery pl-edge"/>`
        + `<rect x="${r1(ex)}" y="${r1(ey-8)}" width="4" height="16" rx="2" class="pl-metal"/>`);
    }
  }

  // --- the body, from above: skin, flight deck glass, tail planes and fin
  const nx = x0 - B.nose, tx = x1 + B.tail, blunt = maxAb > 4;
  const hull = `M${r1(nx)} ${r1(cy)} C${r1(nx)} ${r1(cy-hb*(blunt?0.72:0.42))} ${r1(nx+B.nose*(blunt?0.36:0.42))} ${r1(top)} ${r1(x0)} ${r1(top)}`
    + ` L${r1(x1)} ${r1(top)} C${r1(x1+B.tail*0.42)} ${r1(top)} ${r1(tx-B.tail*0.12)} ${r1(cy-hb*0.34)} ${r1(tx)} ${r1(cy-hb*0.1)}`
    + ` Q${r1(tx+4)} ${r1(cy)} ${r1(tx)} ${r1(cy+hb*0.1)}`
    + ` C${r1(tx-B.tail*0.12)} ${r1(cy+hb*0.34)} ${r1(x1+B.tail*0.42)} ${r1(bot)} ${r1(x1)} ${r1(bot)}`
    + ` L${r1(x0)} ${r1(bot)} C${r1(nx+B.nose*(blunt?0.36:0.42))} ${r1(bot)} ${r1(nx)} ${r1(cy+hb*(blunt?0.72:0.42))} ${r1(nx)} ${r1(cy)} Z`;
  defs.push(`<clipPath id="smHull${n}"><path d="${hull}"/></clipPath>`);
  const plane = d => `M${r1(tx-B.tail*0.52)} ${r1(cy+d*hb*0.3)} L${r1(tx-B.tail*0.14)} ${r1(cy+d*hb*1.02)}`
    + ` L${r1(tx+1)} ${r1(cy+d*hb*1.02)} L${r1(tx-B.tail*0.1)} ${r1(cy+d*hb*0.12)} Z`;
  if(!rear) p.push(`<path d="${plane(-1)} ${plane(1)}" class="pl-wing pl-edge"/>`);
  const tailAt = x1 + B.tail*0.1;
  p.push(`<path d="${hull}" class="pl-fuselage"/><g clip-path="url(#smHull${n})">`
    + (solid ? `<rect x="${r1(nx)}" y="${r1(top)}" width="${r1(tx-nx+8)}" height="${r1(bodyH)}" class="pl-cover"/>`
      : `<path d="M${r1(tailAt)} ${r1(top)} Q${r1(tailAt+B.tail*0.34)} ${r1(cy)} ${r1(tailAt)} ${r1(bot)} L${r1(tx+8)} ${r1(bot)} L${r1(tx+8)} ${r1(top)} Z" class="pl-tail"/>`)
    + `</g><path d="${hull}" class="pl-edge" style="fill:none"/>`);
  if(rear) p.push(`<path d="${plane(-1)} ${plane(1)}" class="pl-wing pl-edge"/>`);   // a T-tail sits over the body
  // the fin, edge on, is the one part that takes the trim
  p.push(`<path d="M${r1(tx-B.tail*0.72)} ${r1(cy)} Q${r1(tx-B.tail*0.4)} ${r1(cy-4)} ${r1(tx-2)} ${r1(cy-1.6)} L${r1(tx-2)} ${r1(cy+1.6)}`
    + ` Q${r1(tx-B.tail*0.4)} ${r1(cy+4)} ${r1(tx-B.tail*0.72)} ${r1(cy)} Z" style="fill:var(--mark, var(--trim, var(--livery-ink)));opacity:.9"/>`);
  // the windscreen: two panes each side of the centreline, wrapping aft
  const gx = nx + B.nose*(blunt?0.2:0.34), gw = B.nose*(blunt?0.17:0.15);
  for(const d of [-1, 1])
    p.push(`<path d="M${r1(gx)} ${r1(cy+d*1.2)} L${r1(gx+gw)} ${r1(cy+d*1.2)} L${r1(gx+gw*1.35)} ${r1(cy+d*hb*0.32)} L${r1(gx+gw*0.3)} ${r1(cy+d*hb*0.32)} Z`
      + ` M${r1(gx+gw*0.45)} ${r1(cy+d*hb*0.36)} L${r1(gx+gw*1.45)} ${r1(cy+d*hb*0.36)} L${r1(gx+gw*2.3)} ${r1(cy+d*hb*0.6)} L${r1(gx+gw*1.35)} ${r1(cy+d*hb*0.6)} Z" class="pl-glass"/>`);

  // --- the cabin: the roof taken off between the first and last bulkhead
  const wall = 6.5;
  p.push(`<rect x="${r1(x0)}" y="${r1(top+wall)}" width="${r1(capLen)}" height="${r1(bodyH-wall*2)}" rx="3"`
    + ` fill="var(--surface-2)" stroke="var(--plane-line)" stroke-width=".8" stroke-opacity=".6"/>`);
  // windows along both walls, one every 21 inches
  for(const y of [top + wall/2, bot - wall/2])
    p.push(`<line x1="${r1(x0+30*PX)}" x2="${r1(x1-24*PX)}" y1="${r1(y)}" y2="${r1(y)}" stroke="var(--plane-glass)" stroke-width="2.2"`
      + ` stroke-dasharray="5.3 7.72" opacity=".75"/>`);

  // --- a faint floor under each cabin, so where one ends and the next starts
  // reads before the seats do
  for(const cb of L.cabins){
    const rs = L.rows.filter(r=>r.c===cb.c); if(!rs.length) continue;
    const a = x0 + rs[0].x*PX, z = x0 + (rs[rs.length-1].x + rs[rs.length-1].pitch)*PX;
    p.push(`<rect x="${r1(a)}" y="${r1(top+wall+.5)}" width="${r1(z-a)}" height="${r1(bodyH-wall*2-1)}" fill="${SM_CABIN_FILL[cb.c]}" fill-opacity=".07"/>`);
  }

  // --- monuments as quiet neutral blocks either side of the aisle, and the
  // passageway at each floor-level door. An earlier version drew lavatory and
  // galley units with glyphs. It was busier than the seats it sits between. The
  // drawing's job is to show where seats can and cannot go; a monument only has
  // to read as "not here".
  const y0 = top + wall + 2, yz = bot - wall - 2;
  for(const m of ((f.geom && f.geom.monuments) || [])){
    const a = Math.max(0, (m.x||0)*L.cabinLength), z = Math.min(L.cabinLength, a + (m.len||0)), bw = (z-a)*PX;
    if(!(bw > 0)) continue;
    // [name on the right side, name on the left side], front to back. The forward
    // lavatory is on the left; a long aft block is lavatories, then the galley.
    const units = m.kind === "galley" ? [["GALLEY", m.lavs > 0 ? "LAV" : "GALLEY"]]
      : m.kind === "closet" ? [["CLOSET", "CLOSET"]]
      : m.kind === "lav" ? (bw > 40 ? [["LAV", "LAV"], ["GALLEY", "GALLEY"]] : [["LAV", "LAV"]]) : [["", ""]];
    const uw = bw/units.length;
    units.forEach((names, u) => [[y0, aisleTop-1], [aisleBot+1, yz]].forEach(([ya, yb], s) => {
      const ux = x0 + a*PX + u*uw, mx = ux + uw/2, my = (ya+yb)/2;
      p.push(`<rect x="${r1(ux+.4)}" y="${r1(ya)}" width="${r1(uw-.8)}" height="${r1(yb-ya)}" rx="3" fill="var(--line-2)" stroke="var(--line)"/>`);
      if(uw > 12 && names[s] && names[s].length*5 < yb-ya)          // a name that would spill out is left off
        p.push(`<text x="${r1(mx)}" y="${r1(my+2.4)}" text-anchor="middle" font-size="6.8" letter-spacing=".4" fill="var(--ink-3)"`
          + ` transform="rotate(-90 ${r1(mx)} ${r1(my)})">${names[s]}</text>`);
    }));
  }
  for(const e of L.exits){
    if(!isFloorExit(e.type)) continue;
    const at = e.x*L.cabinLength, a = x0 + Math.max(0, at-PASSAGE_IN/2)*PX, z = x0 + Math.min(L.cabinLength, at+PASSAGE_IN/2)*PX;
    p.push(`<rect x="${r1(a)}" y="${r1(top+wall)}" width="${r1(z-a)}" height="${r1(bodyH-wall*2)}" fill="var(--surface-2)"/>`
      + `<rect x="${r1(a)}" y="${r1(top+wall)}" width="${r1(z-a)}" height="${r1(bodyH-wall*2)}" fill="var(--ok)" fill-opacity=".16"/>`);
  }

  // --- a sheared tile necessarily reaches past its own pitch, so the last
  // suite in a cabin would otherwise lean into the cabin behind it. Clip each
  // lie-flat cabin to its own extent.
  const clipIds = {};
  for(const cb of L.cabins){
    if(!cb.rows || !(SEAT_KIND[L.kinds[cb.c]] || {}).footwell) continue;
    const rs = L.rows.filter(r=>r.c===cb.c); if(!rs.length) continue;
    const last = rs[rs.length-1];
    // include the run-out, or the clip slices the aft-most suite in half
    const ro = SEAT_KIND[L.kinds[cb.c]].runout || 0;
    const cx0 = x0 + rs[0].x*PX, cx1 = x0 + (last.x + last.pitch + ro)*PX;
    clipIds[cb.c] = `smSuite${n}${cb.c}`;
    defs.push(`<clipPath id="${clipIds[cb.c]}"><rect x="${r1(cx0)}" y="${r1(top)}" width="${r1(cx1-cx0)}" height="${r1(bodyH)}"/></clipPath>`);
  }

  // --- one drawing per size of seat, placed many times. The nose is left, so
  // the cushion is left, the backrest right, and the legroom ahead of both.
  const kinds = {};
  const chair = (c, kind, w, h) => {
    const key = `${c}${kind}${r1(w)}x${r1(h)}`;
    if(kinds[key]) return kinds[key];
    const id = kinds[key] = `smSeat${n}n${Object.keys(kinds).length}`, col = SM_CABIN_FILL[c], rc = kind === "recliner";
    const arm = rc ? 2.7 : 1.7, back = Math.max(2.6, w*(rc ? 0.3 : 0.27)), soft = c === "Y" ? 0.38 : 0.6;
    defs.push(`<g id="${id}">`
      + (rc ? `<rect x="${r1(w*0.02)}" y="${r1(arm+1.2)}" width="${r1(w*0.24)}" height="${r1(h-arm*2-2.4)}" rx="2" fill="${col}" fill-opacity=".34"/>` : "")
      + `<rect x="${r1(rc?w*0.2:0)}" y="${r1(arm*0.7)}" width="${r1(w-back*0.6-(rc?w*0.2:0))}" height="${r1(h-arm*1.4)}" rx="2.6" fill="${col}" fill-opacity="${soft}"/>`
      + `<rect x="${r1(w*(rc?0.26:0.2))}" y="0" width="${r1(w*(rc?0.62:0.66))}" height="${arm}" rx="${arm/2}" fill="${col}" fill-opacity=".9"/>`
      + `<rect x="${r1(w*(rc?0.26:0.2))}" y="${r1(h-arm)}" width="${r1(w*(rc?0.62:0.66))}" height="${arm}" rx="${arm/2}" fill="${col}" fill-opacity=".9"/>`
      + `<rect x="${r1(w-back)}" y=".5" width="${r1(back)}" height="${r1(h-1)}" rx="1.8" fill="${col}"/>`
      + `<rect x="${r1(w-back*0.86)}" y="${r1(h*0.24)}" width="${r1(back*0.62)}" height="${r1(h*0.52)}" rx="1.2" fill="var(--surface)" fill-opacity=".42"/>`
      + `</g>`);
    return id;
  };

  // --- seats, from the placed rows
  const lettered = {};
  for(const r of L.rows){
    const [lft, rgt] = smSplit(r.abreast);
    // The fuselage is a fixed width, so a cabin with fewer seats across has
    // WIDER seats -- an A320 First at 2-2 is two wide seats where economy puts
    // three, not two economy seats pushed against the wall. Each side divides
    // its own band, which is why the two sides of a 1-2 can differ: that lone
    // First seat really is the wide one.
    //
    // Growth is capped, because the spare width in a real cabin does not all go
    // into the seat -- some of it becomes armrest and aisle clearance. Without
    // the cap the single seat of a 1-2 would draw double-width.
    const kind = SEAT_KIND[r.kind] || SEAT_KIND.standard;
    const sizeSide = (band, k) => Math.min(SM_SEAT_W*kind.grow, (band - (k-1)*SM_GAP)/k);
    const shL = sizeSide(leftH, lft), shR = sizeSide(rightH, rgt);
    const l0 = aisleBot + (leftH - (lft*shL + (lft-1)*SM_GAP))/2, r0 = fTop + (rightH - (rgt*shR + (rgt-1)*SM_GAP))/2;
    // i counts from the left window, which is the bottom of the drawing
    const yOf = i => i < lft ? l0 + (lft-1-i)*(shL+SM_GAP) : r0 + (r.abreast-1-i)*(shR+SM_GAP);
    const shOf = i => i < lft ? shL : shR;
    const rx = x0 + r.x*PX, cell = r.pitch*PX;
    const tip = i => `<title>${r.num}${smLetter(r.abreast, i)} · ${esc(CABIN_NAME[r.c])} · ${smPlace(r.abreast, i)} · ${fmt(r.pitch)} in pitch`
      + `${r.atExit ? " · exit row" : ""}</title>`;
    for(let i=0; i<r.seats; i++){
      const sy = yOf(i), sh = shOf(i), col = SM_CABIN_FILL[r.c];
      let lx, ly = sy + sh/2;                          // where this seat's letter goes
      if(kind.footwell){
        // A lie-flat suite in herringbone. Nose is LEFT, so forward is -x.
        //
        // The tile is a PARALLELOGRAM, not a trapezoid: the aisle edge and the
        // wall edge are both full length, offset from one another. That matters
        // because parallelograms tessellate — consecutive suites abut along
        // their diagonals with no gap, which is what gives a herringbone cabin
        // its continuous run of parallel lines. Earlier attempts cut a corner
        // off a rectangle instead, which leaves white wedges between rows and
        // reads as chipped blocks.
        //
        // The shear is mirrored either side of the aisle. That mirroring is
        // the herring's bone: the aisle edge of every suite leads forward, so
        // feet point inboard and heads sit outboard and aft.
        const up = i >= lft, w = Math.max(5.5, cell - 4), skew = sh*0.26;   // a readable angle, not a true 20 degrees
        const yOut = up ? sy : sy + sh, yIn = up ? sy + sh : sy, dn = up ? 1 : -1;
        // a point in the suite: u runs front to back, v from the wall to the aisle
        const at = (u, v) => `${r1(rx + (w+1.2)*u + skew*(1-v))} ${r1(yOut + (yIn-yOut)*v)}`;
        const box = (u0, u1, v0, v1) => `M${at(u0,v0)} L${at(u1,v0)} L${at(u1,v1)} L${at(u0,v1)} Z`;
        p.push(`<g class="sm-seat" data-seat="${r.num}${smLetter(r.abreast, i)}"${clipIds[r.c] ? ` clip-path="url(#${clipIds[r.c]})"` : ""}>${tip(i)}`
          // the shell, the bed inside it, the pillow at the window end, and the
          // footwell that narrows to the aisle
          + `<path d="${box(0,1,0,1)}" fill="${col}" fill-opacity=".3" stroke="${col}" stroke-opacity=".85" stroke-width="1.1" stroke-linejoin="round"/>`
          + `<path d="${box(.1,.9,.13,.86)}" fill="${col}" fill-opacity=".62" stroke="none"/>`
          + `<rect x="${r1(rx + w*0.6 + skew*0.82)}" y="${r1(up ? yOut + sh*0.19 : yOut - sh*0.19 - sh*0.26)}" width="${r1(w*0.24)}" height="${r1(sh*0.26)}" rx="2"`
          + ` fill="var(--surface)" fill-opacity=".8"/>`
          + `<path d="${box(.1,.34,.62,.86)}" fill="${col}" fill-opacity=".55"/></g>`);
        lx = rx + w*0.42 + skew*0.5; ly += dn;
      } else {
        const w = Math.max(5.5, Math.min(cell - 1.5, (SM_DEPTH[r.kind] || SM_DEPTH.standard)*PX)), sx = rx + cell - w - 0.8;
        p.push(`<g class="sm-seat" data-seat="${r.num}${smLetter(r.abreast, i)}">${tip(i)}<rect x="${r1(rx)}" y="${r1(sy)}" width="${r1(cell)}" height="${r1(sh)}" fill="none" pointer-events="all"/>`
          + `<use href="#${chair(r.c, r.kind, w, sh)}" x="${r1(sx)}" y="${r1(sy)}"/></g>`);
        lx = sx + w*(r.kind === "recliner" ? 0.46 : 0.36);
      }
      // letters on the first row of each cabin, and on no other
      if(!lettered[r.c])
        p.push(`<text x="${r1(lx)}" y="${r1(ly+2.4)}" text-anchor="middle" font-size="6.8" font-weight="700" fill="var(--ink)" pointer-events="none">${smLetter(r.abreast, i)}</text>`);
    }
    lettered[r.c] = true;
    if(r.atExit)
      p.push(`<rect x="${r1(rx)}" y="${r1(fTop-2.5)}" width="${r1(cell)}" height="${r1(fBot-fTop+5)}" rx="3" fill="none" stroke="var(--ok)"`
        + ` stroke-width=".9" stroke-dasharray="2.5 2" pointer-events="none"/>`);
    // row numbers down the aisle, where a real map has them
    p.push(`<text x="${r1(rx+cell/2+1)}" y="${r1(aisleMid+2.7)}" text-anchor="middle" font-size="7.4" fill="var(--ink-2)" pointer-events="none">${r.num}</text>`);
  }

  // --- cabin bands, spanning each cabin's placed rows
  for(const cb of L.cabins){
    if(!cb.rows) continue;
    const rs = L.rows.filter(r=>r.c===cb.c);
    const bx = x0 + rs[0].x*PX, last = rs[rs.length-1], bw = (last.x + last.pitch)*PX + x0 - bx;
    p.push(`<line x1="${r1(bx+1)}" y1="${r1(yBand)}" x2="${r1(bx+bw-1)}" y2="${r1(yBand)}" stroke="${SM_CABIN_FILL[cb.c]}" stroke-width="2.5" stroke-linecap="round"/>`);
    // Pick the longest label that fits inside the band. A short First cabin
    // used to render its full name across the cabin behind it.
    const opts = [`${CABIN_NAME[cb.c].toUpperCase()} · ${cb.placed}`,
                  `${CABIN_ABBR[cb.c]} · ${cb.placed}`, String(cb.placed)];
    const label = opts.find(o => o.length * 6.1 < bw);
    if(label) p.push(`<text x="${r1(bx+bw/2)}" y="${r1(yName)}" text-anchor="middle" font-size="8" letter-spacing="1" class="sm-lab" style="fill:${SM_CABIN_FILL[cb.c]}">${esc(label)}</text>`);
  }

  // --- exits on top: the door in each wall, and an arrow out of it
  for(const e of L.exits){
    const ex = Math.min(x1-5, Math.max(x0+5, x0 + e.x*capLen)), w = isFloorExit(e.type) ? 13 : 8;
    for(const d of [-1, 1]){
      const y = cy + d*hb, o = y + d*3.4;
      p.push(`<rect x="${r1(ex-w/2)}" y="${r1(d<0 ? y-.8 : y-wall)}" width="${w}" height="${wall+.8}" rx="1.6" fill="var(--ok)"/>`
        + `<path d="M${r1(ex-3.2)} ${r1(o)} L${r1(ex+3.2)} ${r1(o)} L${r1(ex)} ${r1(o+d*4)} Z" fill="var(--ok)"/>`);
    }
    p.push(`<g><title>Type ${esc(String(e.type))} exit pair, rated ${EXIT_RATING[e.type]} seats in 14 CFR 25.807</title>`
      + `<text x="${r1(ex)}" y="${r1(yExit)}" text-anchor="middle" font-size="8.5" class="mono sm-lab" style="fill:var(--ok)">${esc(String(e.type))}</text>`
      + `<text x="${r1(ex)}" y="${r1(yRate)}" text-anchor="middle" font-size="7.5" class="mono sm-lab" style="fill:var(--ink-3)">${EXIT_RATING[e.type]}</text></g>`);
  }

  // --- the edges to drag: a line across the cabin where each one ends, and a
  // grip under the body. An empty cabin's grip waits where it would open. Grips
  // that would overlap are pushed apart; their lines stay where they are.
  const marks = cabinMarks(L), gx3 = CABINS.map(c => x0 + marks[c]*PX);
  const gp = gx3.slice(), far = 27;
  for(let k = 1; k < 3; k++) if(gp[k] - gp[k-1] < far) gp[k] = gp[k-1] + far;
  CABINS.forEach((c, k) => {
    const gy = bot + 13, col = SM_CABIN_FILL[c], cb = L.cabins.find(x=>x.c===c), n = cb ? cb.placed : 0;
    const what = `${CABIN_NAME[c]}: ${n} seats. Drag to move where it ends, or use the arrow keys.`;
    p.push(`<g class="sm-edge" data-smedge="${c}" tabindex="0" role="slider" aria-orientation="horizontal" aria-label="Where ${CABIN_NAME[c].toLowerCase()} ends"`
      + ` aria-valuemin="0" aria-valuemax="${L.limit}" aria-valuenow="${n}" aria-valuetext="${n} seats"><title>${what}</title>`
      + `<path d="M${r1(gx3[k])} ${r1(top+wall)} L${r1(gx3[k])} ${r1(bot+5)} L${r1(gp[k])} ${r1(gy)}" fill="none" stroke="${col}" stroke-width="1.6"/>`
      + `<path d="M${r1(gx3[k])} ${r1(top+wall)} L${r1(gx3[k])} ${r1(bot+5)} L${r1(gp[k])} ${r1(gy)}" fill="none" stroke="transparent" stroke-width="7"/>`
      + `<rect x="${r1(gp[k]-16)}" y="${r1(gy-5)}" width="32" height="38" fill="transparent"/>`
      + `<rect x="${r1(gp[k]-12)}" y="${r1(gy)}" width="24" height="15" rx="4.5" class="sm-grip" style="fill:${col}"/>`
      + `<path d="M${r1(gp[k]-3.5)} ${r1(gy+4)} l-3.5 3.5 l3.5 3.5 M${r1(gp[k]+3.5)} ${r1(gy+4)} l3.5 3.5 l-3.5 3.5" fill="none" stroke="var(--surface)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<text x="${r1(gp[k])}" y="${r1(gy+25)}" text-anchor="middle" font-size="7.6" class="sm-lab" style="fill:${col}">${CABIN_ABBR[c]}</text></g>`);
  });

  return `<svg class="smplane" data-x0="${r1(x0)}" data-px="${PX}" data-w="${Math.round(W)}" viewBox="0 0 ${Math.round(W)} ${Math.round(H)}" width="100%"`
    + ` style="max-width:${Math.round(W*1.2)}px;${paintVars(lv)}" role="img"`
    + ` aria-label="${esc(f.t)} cabin layout, ${L.placed} seats in `
    + `${L.cabins.filter(c=>c.placed).map(c=>c.placed+" "+CABIN_NAME[c.c]).join(", ")}"><defs>${defs.join("")}</defs>${p.join("")}</svg>`;
}

function smLegend(L){
  const key = (col, label) => `<span style="display:inline-flex;align-items:center;gap:6px">`
    + `<span style="width:11px;height:11px;border-radius:2.5px;background:${col};opacity:.75"></span>`
    + `<span>${esc(label)}</span></span>`;
  const seen = L.rows.map(r=>r.c);
  return `<div class="dim" style="display:flex;gap:6px 16px;flex-wrap:wrap;font-size:11.5px;padding:2px 0 0">`
    + CABINS.filter(c=>seen.includes(c)).map(c=>key(SM_CABIN_FILL[c], CABIN_NAME[c])).join("")
    + key("var(--ok)", "Exit")
    + `<span>Drag the grips to trade one cabin for another. Click a seat to sit in it below.</span>`
    + `<span><b>Green band</b> = clear passageway at a door</span>`
    + (L.rows.some(r=>r.atExit) ? `<span><b>Dashed outline</b> = overwing exit row</span>` : "") + `</div>`;
}

/* ---- the numbers beside it ---- */
/* What the last change to a cabin did to the airline's result. Seats and seat
   kinds do not move the schedule, so when nothing but the fleet's cabins changed
   between two builds, the difference in the result is what the cabin did. */
let smSeen = null;
function smEffect(E){
  if(!E || !E.rev || !E.cost) return null;
  const op = E.rev.stats.rev - E.cost.totals.allocated;
  if(smSeen && smSeen.M === M) return {op, by: smSeen.by};
  const rest = JSON.stringify(Object.assign({}, state, {fleet: state.fleet.map(f => [f.t, f.rng, f.kt, f.gnd, f.turn, f.util]), livery: 0})),
    cabins = JSON.stringify(state.fleet.map(f => [f.F, f.PE, f.Y, f.geom && f.geom.seat]));
  const by = smSeen && smSeen.rest === rest && smSeen.cabins !== cabins ? op - smSeen.op : null;
  smSeen = {M, op, rest, cabins, by};
  return {op, by};
}
function smReadout(L, f){
  const E = econOf(M);

  // Seat-mile cost at this type's own average stage. The cost of a departure
  // does not change when seats are added, so every seat added divides the same
  // number by more — which is exactly why densification is tempting and why
  // the revenue side has to be in the picture beside it.
  let casm = null, prem = null, stage = null;
  try{
    const r = econRate(f.t), R = E && E.rev;
    stage = (r && ECON.types[r.f41] && ECON.types[r.f41].obsStage) || 600;
    const blk = (f.gnd + stage/f.kt*60)/60;
    const c = econFlightCost(f.t, blk);
    // Landing fees follow the seats, and a cabin being dragged is not SPEC's yet.
    if(c && L.seats > 0) casm = (c.direct - c.landing + ECON.station.landingPerDep*L.seats/LAND_REF_SEATS)/(L.seats*stage*SM)*100;
    // Until 30 Dec 2026 this read a field the revenue model stopped returning in
    // September, so the index was always a dash.
    if(R && R.cabins) prem = fareIndex(f, M.flights, R.cabins.mean, stage);
  }catch(e){}

  const cell = (k, v, note, flag) =>
    `<div class="kpi${flag?" flag":""}" style="min-width:0"><div class="k">${esc(k)}</div>`
    + `<div class="v" style="font-size:19px">${v}</div>`
    + (note?`<div class="knote">${esc(note)}</div>`:"") + `</div>`;

  const lenPct = L.seatable > 0 ? L.used/L.seatable*100 : 0;
  const over = L.violations.some(v=>v.kind==="length");
  const past = L.seats > L.limit;

  return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(128px,1fr));gap:8px">`
    + cell("Seats", fmt(L.placed), `${fmt(L.rows.length)} rows in ${fmt(L.spans.length)} section${L.spans.length===1?"":"s"}`, L.placed < L.seats)
    + cell("Exit limit", fmt(L.limit),
        past ? `${fmt(L.seats-L.limit)} over` : `${fmt(L.headroom)} spare`, past)
    + cell("Cabin used", lenPct.toFixed(0)+"<small>%</small>",
        `${fmt(Math.round(L.used))} of ${fmt(Math.round(L.seatable))} in seatable`, over)
    + cell("Flight attendants", fmt(L.fa), `next at ${fmt(L.faNext)} seats`, false)
    + cell("Cost per seat-mile", casm!=null ? casm.toFixed(2)+"<small>¢</small>" : "—",
        stage ? `at ${fmt(Math.round(stage))} nm stage` : "", false)
    + cell("Fare index", prem!=null ? prem.toFixed(2) : "—",
        prem!=null ? (Math.abs(prem-1)<0.005 ? "the fleet average" : (prem>1?"above":"below")+" the fleet's 1.00") : "", false)
    + (w => w ? cell("Airline's result", moneyK(w.op)+"<small>/day</small>", smDrag ? "let go to work it out"
        : w.by===null ? "after every cost" : Math.abs(w.by)<50 ? "no change from your last cabin change" : `${w.by<0?"down":"up"} ${moneyK(Math.abs(w.by))} from your last cabin change`, w.op<0) : "")(smEffect(E))
    + `</div>`;
}

/* ---- the controls ---- */
function smControls(L, f, idx){
  const row = c => {
    const n = +f[c]||0, cb = L.cabins.find(x=>x.c===c);
    const opts = CABIN_KINDS[c] || ["standard"];
    const kind = L.kinds[c];
    const seatCell = opts.length > 1
      ? `<select data-sk="${c}">` + opts.map(k=>
          `<option value="${k}"${k===kind?" selected":""}>${esc(SEAT_KIND[k].label)}</option>`).join("")
        + `</select>`
      : `<span class="dim">${esc(SEAT_KIND[kind].label)}</span>`;
    return `<tr><td class="code">${esc(CABIN_NAME[c])}</td>`
      + `<td class="num"><input type="number" min="0" max="400" data-f="${idx}" data-k="${c}" value="${n}"></td>`
      + `<td>${seatCell}</td>`
      + `<td class="num dim">${smSplit(L.abreast[c]).join("-")}</td>`
      + `<td class="num"><input type="number" min="26" max="90" data-sm="pitch" data-c="${c}" value="${L.pitch[c]}"></td>`
      + `<td class="num dim">${cb&&cb.rows?fmt(cb.rows):"—"}</td>`
      + `<td class="num${cb&&cb.placed<cb.requested?" bad":" dim"}">${n?fmt(cb?cb.placed:0):"—"}</td></tr>`;
  };
  return `<table><thead><tr><th>Cabin</th><th class="r">Seats</th><th>Seat</th><th class="r">Layout</th>`
    + `<th class="r">Pitch (in)</th><th class="r">Rows</th><th class="r">Fitted</th></tr></thead>`
    + `<tbody>${CABINS.map(row).join("")}</tbody></table>`;
}



/* ---- adding a fleet type ----
   Nobody is going to hand-type exit stations and monument offsets, so the form
   opens on a library of known airframes rather than on a blank sheet. Picking
   one fills in the aeroplane; the user supplies the cabin. That is the same
   split the rest of the project runs on -- the airframe is reference data, the
   cabin is a decision.

   The type lands with no aircraft in the roster. Nothing about the schedule
   changes until somebody buys one, so the eight acceptance metrics and the ten
   checks cannot move on the strength of adding a type. */

let smAdding = false, smFrame = "", smErr = "", smCostOpen = false, smSeed = "standard";

function smAddForm(){
  const fr = FRAMES.find(x=>x.id===smFrame);
  const g  = fr ? fr.geom : null;
  const num = (k, v, min, max, step) =>
    `<input type="number" data-nt="${k}" value="${v}" min="${min}" max="${max}"`
    + (step?` step="${step}"`:"") + ` style="width:78px">`;
  // A blank form is a form that tells you off for being empty. Pick an
  // airframe and it arrives with a cabin in it, fitted to that fuselage.
  const seed = SM_CABIN_PRESETS.find(x=>x.id===smSeed) || SM_CABIN_PRESETS[1];
  // A lie-flat cabin keeps the airframe's suite pitch; only chair cabins take
  // the preset's. Seeding 36 inches into a suite row would silently turn twenty
  // Flagship suites back into twenty recliners.
  const seedPitch = g ? applyPresetPitch(g, seed.pitch) : seed.pitch;
  const fitted = g ? fitCabin(g, seed.pitch, seed.shareF, seed.sharePE) : {F:0,PE:0,Y:0};
  const abAll = g ? cabinAbreast(g) : {F:4, PE:6, Y:6};
  const cabinRow = c => {
    const opts = CABIN_KINDS[c] || ["standard"];
    const kind = g ? seatKindOf(g, c) : opts[0];
    const seatCell = opts.length > 1
      ? `<select data-nt="kind${c}">` + opts.map(k=>
          `<option value="${k}"${k===kind?" selected":""}>${esc(SEAT_KIND[k].label)}</option>`).join("")
        + `</select>`
      : `<span class="dim">${esc(SEAT_KIND[kind].label)}</span>`;
    return `<tr><td class="code">${esc(CABIN_NAME[c])}</td>`
      + `<td class="num">${num("seat"+c, fitted[c], 0, 400)}</td>`
      + `<td>${seatCell}</td>`
      + `<td class="num dim">${smSplit(abAll[c]).join("-")}</td>`
      + `<td class="num">${num("pitch"+c, seedPitch[c], 26, 90)}</td></tr>`;
  };
  const econTypes = Object.keys((typeof ECON!=="undefined" && ECON.types) || {}).sort();

  return `<div class="pad">`
    + `<div class="mkt" style="gap:10px;flex-wrap:wrap;align-items:center">`
      + `<span class="dim" style="min-width:96px">Start from</span>`
      + `<select data-nt="frame" style="min-width:230px">`
        + `<option value="">Blank: I will enter the geometry</option>`
        + FRAMES.map(x=>`<option value="${esc(x.id)}"${x.id===smFrame?" selected":""}>${esc(x.name)}</option>`).join("")
      + `</select>`
      + (fr ? `<span class="dim" style="font-size:12.5px">${fmt(g.cabinLength)} in cabin · `
              + `max ${fmt(g.certifiedMax)} seats · ${g.exits.length} exit pairs</span>` : "")
    + `</div>`
    + `<div class="mkt" style="gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px">`
      + `<span class="dim" style="min-width:96px">Code</span>`
      + `<input data-nt="code" maxlength="5" placeholder="738" value="${esc(fr?fr.code:"")}" style="width:78px" class="code">`
      + `<span class="dim">Name</span>`
      + `<input data-nt="name" placeholder="737-800" value="${esc(fr?fr.name:"")}" style="min-width:200px">`
    + `</div>`
    + `<div class="scroll" style="margin-top:12px"><table><thead><tr>`
      + `<th>Performance</th><th class="r">Range (nm)</th><th class="r">Cruise (kt)</th>`
      + `<th class="r">Ground (min)</th><th class="r">Turn (min)</th><th class="r">Block hrs</th>`
      + `<th class="r">Cabin length (in)</th><th class="r">Certified max</th></tr></thead><tbody><tr><td></td>`
      + `<td class="num">${num("rng", fr?fr.rng:2500, 200, 9000)}</td>`
      + `<td class="num">${num("kt",  fr?fr.kt:450, 200, 700)}</td>`
      + `<td class="num">${num("gnd", fr?fr.gnd:35, 10, 120)}</td>`
      + `<td class="num">${num("turn",fr?fr.turn:45, 10, 180)}</td>`
      + `<td class="num">${num("util",fr?fr.util:11, 4, 16, "0.5")}</td>`
      + `<td class="num">${num("cabinLength", g?g.cabinLength:1000, 200, 3000)}</td>`
      + `<td class="num">${num("certifiedMax", g?g.certifiedMax:180, 10, 900)}</td>`
      + `</tr></tbody></table></div>`
    + `<div class="toolbar" style="flex-wrap:wrap;padding-left:0;margin-top:12px">`
      + `<span class="dim" style="font-size:12.5px">Cabin</span>`
      + SM_CABIN_PRESETS.map(x=>`<button class="btn sm${x.id===smSeed?" on":""}" data-ntseed="${x.id}"`
          + ` title="${esc(x.note)}">${esc(x.label)}</button>`).join("")
      + (g ? `<span class="dim" style="font-size:12.5px">${fmt(fitted.F+fitted.PE+fitted.Y)} seats, `
             + `fitted to this airframe. Change anything you like.</span>` : "")
    + `</div>`
    + `<div class="scroll" style="margin-top:12px"><table><thead><tr><th>Cabin</th>`
      + `<th class="r">Seats</th><th>Seat</th><th class="r">Layout</th><th class="r">Pitch (in)</th></tr></thead>`
      + `<tbody>${CABINS.map(cabinRow).join("")}</tbody></table></div>`
    + `<div class="mkt" style="gap:10px;flex-wrap:wrap;align-items:center;margin-top:12px">`
      + `<span class="dim" style="min-width:96px">Cost basis</span>`
      + (fr && !smCostOpen
          ? `<span class="chip">${esc(fr.f41)}</span>`
            + `<span class="dim" style="font-size:12.5px">taken from the airframe</span>`
            + `<button class="btn sm" data-ntcost="1">Change</button>`
            + `<input type="hidden" data-nt="f41" value="${esc(fr.f41)}">`
          : `<select data-nt="f41" style="min-width:150px"><option value="">Leave it uncosted</option>`
            + econTypes.map(t=>`<option value="${esc(t)}"${fr&&fr.f41===t?" selected":""}>${esc(t)}</option>`).join("")
            + `</select>`
            + `<span class="dim" style="font-size:12.5px">An uncosted type flies, but never reaches the P&amp;L. `
            + `The Economics tab will say so.</span>`)
    + `</div>`
    + (smErr ? `<div class="mkt" style="margin-top:12px"><span class="chip bad">${esc(smErr)}</span></div>` : "")
    + `<div class="toolbar" style="margin-top:12px;padding-left:0">`
      + `<button class="btn" data-ntadd="1">Add type</button>`
      + `<button class="btn sm" data-ntcancel="1">Cancel</button>`
      + `<span class="dim" style="font-size:12.5px">It arrives with no aircraft in the roster, `
        + `so nothing about the schedule moves until you buy one.</span>`
    + `</div></div>`;
}

/* Read the form and build the type. Returns an error string, or null. */
function smCommitType(){
  const v = k => { const e = $(`[data-nt="${k}"]`); return e ? e.value : ""; };
  const n = (k, d) => { const x = parseFloat(v(k)); return isFinite(x) ? x : d; };
  const code = v("code").trim().toUpperCase();
  if(!code) return "A type needs a code.";
  if(!TYPE_CODE_RE.test(code)) return "A code is up to five letters, digits or hyphens.";
  if(state.fleet.some(f=>f.t===code)) return `There is already a type called ${code}.`;

  const fr = FRAMES.find(x=>x.id===smFrame);
  const geom = fr ? JSON.parse(JSON.stringify(fr.geom))
                  : {abreast:{F:4,PE:6,Y:6}, exits:[{type:"C",x:0},{type:"C",x:1}], monuments:[]};
  geom.cabinLength  = n("cabinLength", 1000);
  geom.certifiedMax = n("certifiedMax", 180);
  geom.pitch = {F:n("pitchF",36), PE:n("pitchPE",34), Y:n("pitchY",30)};

  const t = {t:code, name:v("name").trim() || code, origin:"user",
             F:n("seatF",0), PE:n("seatPE",0), Y:n("seatY",0),
             rng:n("rng",2500), kt:n("kt",450), gnd:n("gnd",35),
             turn:n("turn",45), util:n("util",11), geom: cleanGeom(geom)};
  const f41 = v("f41"); if(f41) t.f41 = f41;
  if(t.F + t.PE + t.Y <= 0) return "A type needs at least one seat.";

  state.fleet.push(t);
  state.roster = Object.assign({}, state.roster); state.roster[code] = 0;
  smAdding = false; smFrame = ""; smErr = "";
  smType = code;
  return null;
}


/* ---- renaming a type ----
   A code is not just a label: routes carry their gauge as `mix` keyed by type
   code, and the roster is keyed the same way. Changing one without the others
   would orphan every route flying it, so the rename migrates all three
   together or does nothing at all. */
let smRenaming = false, smRenErr = "";

function smRenameRefs(oldT, newT){
  let routes = 0;
  for(const r of state.routes || []){
    if(!r.mix || r.mix[oldT] === undefined) continue;
    r.mix[newT] = r.mix[oldT]; delete r.mix[oldT]; routes++;
  }
  if(state.roster && state.roster[oldT] !== undefined){
    state.roster[newT] = state.roster[oldT]; delete state.roster[oldT];
  }
  if(state.feed && state.feed[oldT] !== undefined){
    state.feed[newT] = state.feed[oldT]; delete state.feed[oldT];
  }
  const types = state.livery && state.livery.types;
  if(types && types[oldT]){
    const all = Object.assign({}, types, {[newT]: types[oldT]}); delete all[oldT];
    state.livery = Object.assign({}, state.livery, {types: all});
  }
  return routes;
}

function smCommitRename(f){
  const code = ($('[data-rn="code"]') || {}).value;
  const name = ($('[data-rn="name"]') || {}).value;
  const c = (code || "").trim().toUpperCase();
  if(!c) return "A type needs a code.";
  if(!TYPE_CODE_RE.test(c)) return "A code is up to five letters, digits or hyphens.";
  if(c !== f.t && state.fleet.some(x=>x.t===c)) return `There is already a type called ${c}.`;
  const moved = c !== f.t ? smRenameRefs(f.t, c) : 0;
  f.name = (name || "").trim() || c;
  f.t = c; smType = c; smRenaming = false; smRenErr = "";
  applyLivery();
  return {moved};
}

function smRenameForm(f){
  return `<div class="mkt" style="gap:10px;flex-wrap:wrap;align-items:center">`
    + `<span class="dim" style="min-width:60px">Code</span>`
    + `<input data-rn="code" maxlength="5" class="code" style="width:78px" value="${esc(f.t)}">`
    + `<span class="dim">Name</span>`
    + `<input data-rn="name" style="min-width:200px" value="${esc(f.name || f.t)}">`
    + `<button class="btn sm" data-rnsave="1">Save</button>`
    + `<button class="btn sm" data-rncancel="1">Cancel</button>`
    + (smRenErr ? `<span class="chip bad">${esc(smRenErr)}</span>`
                : `<span class="dim" style="font-size:12.5px">Routes and roster follow the code.</span>`)
    + `</div>`;
}

/* ---- dragging the edge of a cabin ----
   Moving an edge trades the cabins either side of it: pull First back and the
   cabin behind it takes the space. Economy's own edge opens or closes the space
   at the back. The marks a drag starts from are kept, so dragging out and back
   again returns the cabin you had. */
let smDrag = null, smFocus = null;

function smTrial(d, x){
  const L = d.L, m = Object.assign({}, d.marks), had = L.cabins.find(k=>k.c==="PE").rows > 0;
  if(d.c === "F"){ m.F = x; m.PE = had ? Math.max(x, m.PE) : x; }
  else if(d.c === "PE") m.PE = Math.max(m.F, x);
  else m.Y = x;
  m.Y = Math.max(m.PE, m.Y);
  const n = cabinToMarks(d.f, m);
  // a cabin still on the rows it had keeps its own count, short last row and all
  for(const k of L.cabins) if(k.rows*L.abreast[k.c] === n[k.c]) n[k.c] = +d.f[k.c] || 0;
  return n;
}
/* Draw the trial cabin: the map, the numbers and the seat counts in the table. */
function smShow(d, n){
  if(CABINS.every(c => n[c] === d.now[c])) return;
  d.now = n;
  const t = Object.assign({}, d.f, n), L = seatmapLayout(t), host = $("#seatmapPanel");
  host.querySelector(".sm-scroll").innerHTML = smSvg(L, t);
  host.querySelector(".sm-read").innerHTML = smReadout(L, t);
  for(const c of CABINS){ const i = host.querySelector(`input[data-k="${c}"]`); if(i) i.value = n[c]; }
  const g = host.querySelector(`[data-smedge="${d.c}"]`); if(g) g.classList.add("on");
}
const smStart = c => { const f = smFleet(), L = seatmapLayout(f);
  return {c, f, L, marks: cabinMarks(L), now: {F:+f.F||0, PE:+f.PE||0, Y:+f.Y||0}}; };
function smFinish(d, keep){
  const same = CABINS.every(c => d.now[c] === (+d.f[c]||0));
  if(!keep || same){ drawSeatmap(); return; }
  Object.assign(d.f, d.now);
  smFocus = d.c;                                   // the redraw replaces the grip, so give it back the focus
  rebuild(`${d.f.t} cabin`);
}
(function(){
  const host = $("#seatmapPanel"); if(!host) return;
  const inch = (box, e) => { const s = box.querySelector("svg"), r = s.getBoundingClientRect();
    return ((e.clientX - r.left)/r.width*s.dataset.w - s.dataset.x0)/s.dataset.px; };
  host.addEventListener("pointerdown", e => {
    const g = e.target.closest && e.target.closest("[data-smedge]"), box = g && g.closest(".sm-scroll");
    if(!box || e.button > 0) return;
    e.preventDefault();
    smDrag = smStart(g.dataset.smedge);
    smDrag.off = smDrag.marks[smDrag.c] - inch(box, e);      // hold the grip where it was taken
    g.classList.add("on");
    // The drawing under the pointer is replaced as it moves. Its box is not.
    try{ box.setPointerCapture(e.pointerId); }catch(err){}
    const move = v => { if(smDrag) smShow(smDrag, smTrial(smDrag, Math.max(0, Math.min(smDrag.L.cabinLength, inch(box, v) + smDrag.off)))); };
    const end = keep => { box.removeEventListener("pointermove", move); box.removeEventListener("pointerup", up);
      box.removeEventListener("pointercancel", no); document.removeEventListener("keydown", esc1);
      const d = smDrag; smDrag = null; if(d) smFinish(d, keep); };
    const up = () => end(true), no = () => end(false), esc1 = v => { if(v.key === "Escape") end(false); };
    box.addEventListener("pointermove", move); box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", no); document.addEventListener("keydown", esc1);
  });
  // one row at a time from the keyboard
  host.addEventListener("keydown", e => {
    const g = e.target.closest && e.target.closest("[data-smedge]"), way = {ArrowRight:1, ArrowUp:1, ArrowLeft:-1, ArrowDown:-1}[e.key];
    if(!g || !way || smDrag) return;
    e.preventDefault();
    const d = smStart(g.dataset.smedge), step = 10*way;
    for(let x = d.marks[d.c] + step; x > -step && x < d.L.cabinLength + 20; x += step){
      const n = smTrial(d, x);
      if((n[d.c] - d.now[d.c])*way > 0){ smShow(d, n); smFinish(d, true); return; }
    }
  });
})();

/* A change nothing outside this panel reads: saved, one step on Undo, redrawn. */
function smLook(label){
  save();
  if(typeof pushUndo === "function"){ pushUndo(label); markCommitted(); }
  drawSeatmap();
}

/* ---- assembly ---- */
function drawSeatmap(){
  const host = $("#seatmapPanel"); if(!host) return;
  if(!smType || !state.fleet.some(f=>f.t===smType)) smType = state.fleet[0] && state.fleet[0].t;
  const f = smFleet(); if(!f){ host.innerHTML = ""; return; }
  // Everything here is replaced, so whatever had the focus gets it back at the end.
  const at = document.activeElement, ds = at && host.contains(at) ? at.dataset : {};
  const back = smFocus ? `[data-smedge="${smFocus}"]` : ds.smedge ? `[data-smedge="${ds.smedge}"]`
    : ds.sm ? `[data-sm="${ds.sm}"][data-c="${ds.c}"]` : ds.k ? `input[data-k="${ds.k}"]` : ds.sk ? `[data-sk="${ds.sk}"]` : "";
  smFocus = null;
  const idx = state.fleet.findIndex(x=>x.t===f.t);
  const L = seatmapLayout(f);

  const chips = state.fleet.map(x=>
    `<button class="btn sm${!smAdding&&x.t===f.t?" on":""}" data-smtype="${esc(x.t)}">${esc(x.t)}`
    + `<span class="dim" style="margin-left:6px">${fmt(x.F+x.PE+x.Y)}</span></button>`).join("")
    + `<button class="btn sm${smAdding?" on":""}" data-ntopen="1" title="Add a fleet type">+ Add type</button>`;

  if(smAdding){
    host.innerHTML = `<div class="toolbar" style="flex-wrap:wrap">${chips}</div>` + smAddForm();
    return;
  }

  const presets = SM_CABIN_PRESETS.map(p=>
    `<button class="btn sm" data-smpreset="${p.id}" title="${esc(p.note)}">${esc(p.label)}</button>`).join("");
  // Saved state carries a full copy of geom, so a change to the shipped
  // airframe cannot reach anyone who has already edited this type. Nothing is
  // wrong with that -- their edits are real work -- but they need a way back.
  const base = FLEET_BASE.find(x=>x.t===f.t);
  const drifted = base && base.geom
    && JSON.stringify(base.geom.pitch) !== JSON.stringify(f.geom.pitch);
  const usedBy = (state.routes || []).filter(r=>r.mix && r.mix[f.t]).length;
  const delBtn = state.fleet.length > 1
    ? `<button class="btn sm" data-smdel="1"${usedBy?' disabled title="'+usedBy+' route'+(usedBy===1?'':'s')
        +' fly this type. Move them to another gauge first."':' title="Remove this type from the fleet"'}>`
      + `Delete${usedBy?` · ${usedBy} route${usedBy===1?"":"s"}`:""}</button>`
    : "";
  const resetBtn = drifted
    ? `<button class="btn sm" data-smreset="1" title="Restore the shipped pitch for this airframe. `
      + `Seat counts are not touched.">Reset pitch</button>`
      + `<span class="dim" style="font-size:12.5px">Pitch differs from the shipped ${esc(f.t)}.</span>`
    : "";

  const bad = L.violations.length
    ? `<div class="pad">${L.violations.map(v=>
        `<div class="mkt"><span class="chip bad">${esc(v.kind)}</span>`
        + `<span>${esc(v.msg)}</span></div>`).join("")}</div>`
    : `<div class="pad"><p class="note">This cabin fits and is within its exits. `
      + `The most seats it could take at the current economy pitch is `
      + `<b>${fmt(seatCeiling(f))}</b>.</p></div>`;

  host.innerHTML =
      `<div class="toolbar" style="flex-wrap:wrap">${chips}</div>`
    + `<div class="pad sm-side">${liverySideView(f, 440)}</div>`
    + `<div class="pad"><div class="sm-scroll">${smSvg(L, f)}</div>${smLegend(L)}</div>`
    + `<div class="pad sm-read">${smReadout(L, f)}</div>`
    + `<div id="cvHost"></div>`
    + `<div class="toolbar" style="flex-wrap:wrap"><span class="dim" style="font-size:12.5px">Presets</span>`
      + `${presets}${resetBtn}<button class="btn sm" data-rnopen="1">Rename</button>${delBtn}</div>`
    + (smRenaming ? `<div class="pad">${smRenameForm(f)}</div>` : "")
    + `<div class="scroll">${smControls(L, f, idx)}</div>`
    + bad;
  if(typeof drawCabinView === "function") drawCabinView(f, L);
  const g = back && host.querySelector(back);
  if(g){ g.focus({preventScroll:true}); if(g.type === "number"){ const v = g.value; g.value = ""; g.value = v; } }   // caret to the end
}

/* ---- events ---- */
function smEvent(t){
  if(typeof cvEvent === "function" && cvEvent(t)) return true;
  if(t.dataset && t.dataset.smtype){ smType = t.dataset.smtype; smAdding = false; smRenaming = false; drawSeatmap(); return true; }
  if(t.dataset && t.dataset.ntopen){ smAdding = true; smErr = ""; smCostOpen = false; drawSeatmap(); return true; }
  if(t.dataset && t.dataset.ntseed){ smSeed = t.dataset.ntseed; smErr = ""; drawSeatmap(); return true; }
  if(t.dataset && t.dataset.ntcost){ smCostOpen = true; drawSeatmap(); return true; }
  if(t.dataset && t.dataset.ntcancel){ smAdding = false; smErr = ""; drawSeatmap(); return true; }
  if(t.dataset && t.dataset.nt && /^kind(F|PE|Y)$/.test(t.dataset.nt)){
    const c = t.dataset.nt.slice(4), fr = FRAMES.find(x=>x.id===smFrame);
    if(fr){ fr.geom.seat = Object.assign({}, fr.geom.seat, {[c]: t.value});
            fr.geom.pitch = Object.assign({}, fr.geom.pitch, {[c]: defaultPitchFor(t.value, c)}); }
    drawSeatmap(); return true;
  }
  if(t.dataset && t.dataset.nt === "frame"){ smFrame = t.value; smErr = ""; smCostOpen = false; drawSeatmap(); return true; }
  if(t.dataset && t.dataset.ntadd){
    const err = smCommitType();
    if(err){ smErr = err; drawSeatmap(); return true; }
    // A new type changes what the fleet can fly, so rebuild rather than redraw.
    save(); rebuild(`adding ${smType}`);
    return true;
  }
  if(t.dataset && t.dataset.nt){ return true; }   // other form fields: read on submit
  if(t.dataset && t.dataset.smreset){
    const f = smFleet(), base = f && FLEET_BASE.find(x=>x.t===f.t);
    if(f && base && base.geom){ f.geom.pitch = JSON.parse(JSON.stringify(base.geom.pitch)); smLook(`${f.t} pitch`); }
    return true;
  }
  if(t.dataset && t.dataset.smdel){
    const f = smFleet(); if(!f) return true;
    const used = (state.routes || []).filter(r=>r.mix && r.mix[f.t]).length;
    if(used){ toast(`${f.t} is flown by ${used} route${used===1?"":"s"}. Move them first`); return true; }
    const i = state.fleet.findIndex(x=>x.t===f.t);
    if(i < 0 || state.fleet.length <= 1) return true;
    state.fleet.splice(i, 1);
    if(state.roster) delete state.roster[f.t];
    if(state.feed) delete state.feed[f.t];
    applyLivery();                               // its paint goes with it
    smType = state.fleet[Math.min(i, state.fleet.length-1)].t;
    smRenaming = false;
    save(); rebuild(`removing ${f.t}`);
    toast(`${f.t} removed from the fleet`);
    return true;
  }
  if(t.dataset && t.dataset.rnopen){ smRenaming = true; smRenErr = ""; drawSeatmap(); return true; }
  if(t.dataset && t.dataset.rncancel){ smRenaming = false; smRenErr = ""; drawSeatmap(); return true; }
  if(t.dataset && t.dataset.rnsave){
    const f = smFleet(); if(!f) return true;
    const r = smCommitRename(f);
    if(typeof r === "string"){ smRenErr = r; drawSeatmap(); return true; }
    save(); rebuild("rename");
    toast(r.moved ? `Renamed. ${r.moved} route${r.moved===1?"":"s"} moved with it.` : "Renamed.");
    return true;
  }
  if(t.dataset && t.dataset.rn){ return true; }
  if(t.dataset && t.dataset.smpreset){
    const p = SM_CABIN_PRESETS.find(x=>x.id===t.dataset.smpreset), f = smFleet();
    if(p && f){ f.geom = f.geom || {}; f.geom.pitch = applyPresetPitch(f.geom, p.pitch);
                smLook(`${f.t} pitch`);
                toast(`${f.t} set to ${p.pitch.F} / ${p.pitch.PE} / ${p.pitch.Y} inch pitch`); }
    return true;
  }
  if(t.dataset && t.dataset.sk){
    const f = smFleet(); if(!f) return true;
    const c = t.dataset.sk;
    f.geom = f.geom || {};
    f.geom.seat  = Object.assign({}, f.geom.seat,  {[c]: t.value});
    // The pitch that suited a recliner is wrong for a suite and vice versa, so
    // the kind carries its own. Seats across follow automatically.
    f.geom.pitch = Object.assign({}, f.geom.pitch, {[c]: defaultPitchFor(t.value, c)});
    // a suite and a recliner earn different fares, so this is not only a look
    rebuild(`${f.t} seats`);
    toast(`${f.t} ${CABIN_NAME[c].toLowerCase()} set to ${SEAT_KIND[t.value].label.toLowerCase()}`);
    return true;
  }
  if(t.dataset && t.dataset.sm){
    const f = smFleet(); if(!f) return true;
    f.geom = f.geom || {};
    // pitch only: abreast is fuselage width, not a decision, so it is shown
    // as the layout it produces and cannot be typed over.
    if(t.dataset.sm !== "pitch") return true;
    f.geom.pitch = Object.assign({}, f.geom.pitch);
    const v = +t.value || 0;
    if(v < PITCH_IN[0] || v > PITCH_IN[1]) return true;             // half-typed: a 3 on its way to being a 32
    f.geom.pitch[t.dataset.c] = v;
    smLook(`${f.t} pitch`);
    return true;
  }
  return false;
}
