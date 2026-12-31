/* ---------- the cabin in 3D ----------
   What the seatmap lays out, seen from inside. It reads a finished layout from
   seatmapLayout() and the livery, and draws them; it decides nothing and writes
   nothing, so no metric or check can move because of this file.

   Every row stands where the layout put it, at its own pitch, in inches. The
   seats are modelled here from simple rounded parts, so there is no picture to
   download and nothing leaves the page.

   The light is what makes it look real, and it is made slowly: each pass lights
   the whole scene from one direction with real shadows, and the passes are
   averaged. Directions are drawn from the ceiling, the windows and the sun, so
   the average has soft shadows, dark footwells and smooth edges. It draws until
   it has PASSES of them and then stops, so a still picture costs nothing.

   A view (cvView) is one scene from one place at one size. The big picture is
   one, and each small picture of a seat is another, so neither disturbs the
   other.

   Needs WebGL 2 with float targets. cvReady() says no where that is missing,
   and the panel says so in words. */

const CV_PASSES = 96;
// the inside of each fuselage, in inches: half the width at the armrest, the
// height over the aisle, and the aisle, by seats across in economy
const CV_BODY = {6:{W:73, H:86, aisle:19}, 5:{W:65, H:84, aisle:20}, 4:{W:54, H:79, aisle:19.5}, 3:{W:41.5, H:72, aisle:17.5}};
const CV_UNIT = 20.2;                                   // one economy seat and its armrest
const CV_WIN = 21, CV_WINY = 41;                        // window spacing, and how high they sit

/* -- shapes -- */
const cvSmooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a)/(b - a))); return t*t*(3 - 2*t); };
const cvMesh = () => ({v: [], i: [], n: 0});
/* Slide the lower part of a shape along z: all of it below `y0`, none above `y1`. */
function cvShear(M, y0, y1, by){
  for(let i = 0; i < M.v.length; i += 9){ const y = M.v[i+1], t = Math.max(0, Math.min(1, (y1 - y)/(y1 - y0))); M.v[i+2] += by*t;
    if(t > 0 && t < 1){ const n = cvUnit([M.v[i+3], M.v[i+4] + by/(y1 - y0)*M.v[i+5], M.v[i+5]]); for(let k = 0; k < 3; k++) M.v[i+3+k] = n[k]; } }
  return M;
}
/* Add a grid of triangles whose normals are worked out from their own faces. */
function cvAdd(M, pts, tris, mat, uv, turn){
  const N = pts.map(() => [0, 0, 0]);
  for(const [a, b, c] of tris){
    const A = pts[a], B = pts[b], C = pts[c];
    const ux = B[0]-A[0], uy = B[1]-A[1], uz = B[2]-A[2], vx = C[0]-A[0], vy = C[1]-A[1], vz = C[2]-A[2];
    const n = [uy*vz-uz*vy, uz*vx-ux*vz, ux*vy-uy*vx];
    for(const k of [a, b, c]) for(let j = 0; j < 3; j++) N[k][j] += n[j];
  }
  pts.forEach((p, k) => {
    const n = N[k], l = Math.hypot(n[0], n[1], n[2]) || 1, q = turn ? turn(p) : p, m = turn ? turn(n, 1) : n, t = uv ? uv[k] : [p[0], p[2]];
    M.v.push(q[0], q[1], q[2], m[0]/l, m[1]/l, m[2]/l, t[0], t[1], mat);
  });
  for(const t of tris) M.i.push(M.n + t[0], M.n + t[1], M.n + t[2]);
  M.n += pts.length;
}
/* A box with rounded edges: centre, size, radius, material. `o.fn` bends it,
   `o.n` is how finely each side is cut so that a bend has something to bend. */
let cvLod = 0;                                          // how simple a copy to cut: 0 close to, 1 a few rows off, 2 and 3 further down the cabin
function cvBox(M, cx, cy, cz, w, h, d, r, mat, o){
  o = o || {};
  const half = [w/2, h/2, d/2], k = cvLod > 1 ? 1 : cvLod ? o.k > 2 ? 2 : 1 : o.k || 2, n = (o.n || [1, 1, 1]).map(v => Math.ceil(v/[1, 2, 4, 6][cvLod])), ax = [], inn = [];
  half.forEach((H, a) => {
    const R = Math.min(r, H*0.98), q = H - R, l = []; inn[a] = q;
    for(let j = k; j > 0; j--) l.push(-(q + R*Math.tan(j/k*Math.PI/4)));
    for(let j = 0; j <= n[a]; j++) l.push(-q + 2*q*j/n[a]);
    for(let j = 1; j <= k; j++) l.push(q + R*Math.tan(j/k*Math.PI/4));
    ax[a] = l;
  });
  const id = new Map(), pts = [], tris = [], S = ax.map(l => l.length);
  const at = (i, j, l) => {
    const key = (i*S[1] + j)*S[2] + l; if(id.has(key)) return id.get(key);
    const p = [ax[0][i], ax[1][j], ax[2][l]], q = p.map((v, a) => Math.max(-inn[a], Math.min(inn[a], v)));
    const e = p.map((v, a) => v - q[a]), L = Math.hypot(e[0], e[1], e[2]) || 1, R = half.map((H, a) => H - inn[a]);
    const z = [cx + q[0] + e[0]/L*R[0], cy + q[1] + e[1]/L*R[1], cz + q[2] + e[2]/L*R[2]];
    if(o.fn) o.fn(z);
    pts.push(z); id.set(key, pts.length - 1); return pts.length - 1;
  };
  for(let a = 0; a < 3; a++){
    const b = (a + 1) % 3, c = (a + 2) % 3;
    for(const side of [0, S[a] - 1]) for(let i = 0; i < S[b] - 1; i++) for(let j = 0; j < S[c] - 1; j++){
      const P = (u, v) => { const t = []; t[a] = side; t[b] = u; t[c] = v; return at(t[0], t[1], t[2]); };
      const q = [P(i, j), P(i+1, j), P(i+1, j+1), P(i, j+1)];
      side ? tris.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]) : tris.push([q[0], q[2], q[1]], [q[0], q[3], q[2]]);
    }
  }
  cvAdd(M, pts, tris, mat, null, o.turn);
}
/* A flat picture: four corners, from bottom left round to top left. */
function cvQuad(M, c, mat, uv, turn, fn){
  if(fn) c.forEach(fn);
  cvAdd(M, c, [[0, 1, 2], [0, 2, 3]], mat, [[uv[0], uv[3]], [uv[2], uv[3]], [uv[2], uv[1]], [uv[0], uv[1]]], turn);
}
/* A strip of points carried from ring to ring. */
function cvLoft(M, rings, mat, uvs, turn){
  const w = rings[0].length, pts = [].concat(...rings), tris = [];
  for(let r = 0; r < rings.length - 1; r++) for(let i = 0; i < w - 1; i++){
    const a = r*w + i; tris.push([a, a+1, a+w+1], [a, a+w+1, a+w]); }
  cvAdd(M, pts, tris, mat, uvs, turn);
}

// what each number in a mesh is made of: [roughness, reflectance, pattern]
const CV_MAT = {fabric:0, insert:1, accent:2, shell:3, dark:4, metal:5, tray:6, carpet:7, wall:8, bin:9, ceiling:10,
  window:11, picture:12, lamp:13, wood:14, leather:15, leather2:16, panel:17, stripe:18, studio:19, decal:20,
  cushion:21, trim:22, piping:23, strap:24, arm:25, cap:26, stone:27, tweed:28, card:29, suite:30, wash:31};
const CV_FEEL = [[.5,.04,2],[.5,.04,2],[.42,.042,2],[.42,.045,0],[.34,.045,0],[.3,.55,0],[.5,.04,0],[1,.02,3],[.55,.04,4],[.42,.045,5],
  [.9,.03,6],[.1,.04,7],[.12,.045,8],[1,.03,9],[.28,.045,10],[.5,.045,2],[.5,.045,2],[.5,.04,0],[.4,.045,0],[.95,.02,11],[.5,.04,12],
  [.55,.04,2],[.44,.5,0],[.5,.04,0],[.75,.04,14],[.5,.04,0],[.6,.04,0],[.22,.05,15],[.95,.03,13],[.5,.04,0],[.42,.045,0],[1,.03,16]];
// where things are in the picture sheet, as fractions of it: x0, y0, x1, y1
const CV_PIC = {screen:[.002,.004,.498,.62], exit:[.002,.65,.248,.84], belts:[.252,.65,.498,.84], name:[.502,.004,.998,.3]};

/* -- seats --
   Each faces forward, which is -z. z = 0 is the foot of the backrest, x = 0 the
   middle of the group and y = 0 the floor.

   A seat is mostly cushions, and a cushion is not a box: it is fullest in the
   middle, rolls over at the edge and has a sewn line round it. cvPad() makes
   one. What is finer than that, the seams and creases in the cover, is drawn by
   the shader from the cushion's own inches. */
const CV_SEW = {none:0, swept:1, seat:2, head:3, tucks:4, channels:5, tweed:6};   // how a cover is sewn
const cvSewn = (mat, sew) => mat + 32*CV_SEW[sew];
const cvFull = (v, k) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(v), k)), 0.45);   // 1 in the middle, 0 at the edge
function cvSteps(n, cuts){                              // -1 to 1, closer together where the edge rolls over
  const out = [], m = cvLod > 2 ? n > 9 ? 2 : 1 : cvLod > 1 ? n > 9 ? 4 : 2 : Math.ceil(n/(1 + cvLod));
  for(let i = 0; i <= m; i++) out.push(-0.86 + 1.72*i/m);
  for(const e of [[0.94, 0.985, 1], [0.95, 1], [0.95, 1], [1]][cvLod]) out.push(e, -e);
  for(const c of cuts || []) out.push(c);
  return out.sort((a, b) => a - b).filter((v, i, l) => !i || v - l[i-1] > 0.004);
}
/* How big a round corner is, as a share of the most there is room for, from how
   round it is asked to be: 0 is square and 1 a half circle. */
const cvCorner = c => c ? (1 - Math.sqrt(1 - c/2))/0.2929 : 0;
/* `w` by `h` inches, `front` and `back` how far it swells either way, `k` how
   square its section is, `arch` and `foot` how round the top and bottom corners
   are. Each row of points is as wide as the outline at its height, and there are
   extra rows where a corner turns, so a corner is a curve and never a point. `cuts` are heights where the cover changes, one more in `mats` than in
   `cuts`. `d(x, y)` adds a shape of its own and `put([x, y, depth])` stands it
   in the seat. `welt` is a sewn cord round the edge: [thickness, material]. */
function cvPad(M, o){
  const W = o.w/2, H = o.h/2, R = Math.min(W, H), k = o.k || 5, kt = o.kt || k, cuts = o.cuts || [], mats = o.mats || [o.mat];
  const ra = R*cvCorner(o.arch), rf = R*cvCorner(o.foot), turns = [];
  for(const [r, g] of [[ra, 1], [rf, -1]]) if(r > 0.15) for(let i = 0, q = Math.min([6, 4, 3, 2][cvLod], Math.ceil(r*1.2) + 1); i < q; i++) turns.push(g*(H - r + r*Math.sin(i/q*Math.PI/2))/H);
  const S = cvSteps(o.nx || 8), T = cvSteps(o.ny || 8, [...cuts.map(c => c/H), ...turns]);
  const flat = (s, t) => { const y = t*H, r = y > 0 ? ra : rf, e = Math.max(0, Math.abs(y) - (H - r));
    return [s*(W - r + Math.sqrt(Math.max(0, r*r - e*e))), y]; };
  const at = (s, t, dep) => { const [x, y] = flat(s, t), e = cvFull(s, k)*cvFull(t, kt);
    return [x, y, dep*e + (dep > 0 && o.d ? o.d(x, y)*Math.min(1, e*1.25) : 0)]; };
  const sheet = (rows, dep, mat) => { const pts = [], uv = [], tris = [], n = S.length;
    for(const t of rows) for(const s of S){ const p = at(s, t, dep); uv.push([p[0], p[1]]); pts.push(o.put(p)); }
    for(let r = 0; r < rows.length - 1; r++) for(let i = 0; i < n - 1; i++){ const a = r*n + i; tris.push([a, a+1, a+n+1], [a, a+n+1, a+n]); }
    cvAdd(M, pts, tris, mat, uv, o.turn); };
  let from = 0;
  mats.forEach((mat, i) => { const c = i < cuts.length ? cuts[i]/H : 2, to = i < cuts.length ? T.findIndex(t => t >= c - 0.0045) : T.length - 1;
    sheet(T.slice(from, to + 1), o.front, mat); if(o.back) sheet(T.slice(from, to + 1), -o.back, (o.backs || mats)[i]); from = to; });
  if(o.welt && cvLod < 2){
    const [r, mat] = o.welt, rim = [...S.map(s => [s, 1]), ...T.slice(0, -1).reverse().map(t => [1, t]), ...S.slice(0, -1).reverse().map(s => [s, -1]), ...T.slice(1).map(t => [-1, t])];
    cvLoft(M, rim.map(([s, t]) => { const [x, y] = flat(s, t), l = Math.hypot(x/W, y/H) || 1, a = x/W/l, b = y/H/l;
      return Array.from({length:7 - 2*cvLod}, (_, j) => { const q = j/(6 - 2*cvLod)*Math.PI*2; return o.put([x + a*r*Math.cos(q), y + b*r*Math.cos(q), r*Math.sin(q)]); }); }), mat, null, o.turn);
  }
}
/* A headrest between two wings that fold forward to hold a sleeping head. */
function cvWings(M, w, h, o){
  const m = CV_MAT, half = w*0.33, fold = p => { const a = Math.abs(p[0]) - half; if(a > 0){ const e = a*a/(a + 1.6); p[2] += e*0.86; p[0] -= Math.sign(p[0])*(a - e)*0.12 + Math.sign(p[0])*e*0.42; } return o.put(p); };
  cvPad(M, {w, h, front:0.35, back:1.15, k:14, kt:9, arch:0.66, foot:0.8, nx:18, ny:5, mats:[o.wing], put:fold, turn:o.turn, welt:[0.17, o.edge || m.trim]});
  cvPad(M, {w:w*0.7, h:h*0.97, front:2.5, back:0.2, k:4.4, kt:3.4, arch:0.36, foot:0.36, nx:14, ny:9, mats:[cvSewn(m.accent, "head")], turn:o.turn,
    d:(x) => 0.5*Math.pow(Math.abs(x)/(w*0.35), 3), put:p => { p[2] += 0.3; return o.put(p); }});
}
/* A lap belt, left lying across the cushion. `top(x, z)` is the cushion. */
function cvBelt(M, x, hw, top, vary, turn){
  if(cvLod > 1) return;
  const m = CV_MAT, sag = 3.4 + 3*vary, off = (vary - 0.5)*5, N = cvLod ? 9 : 20, rings = [], mid = s => [x + s*hw, -2.6 - sag*Math.pow(Math.cos(s*Math.PI/2), 0.8) - 0.5*Math.sin(s*5 + vary*9)];
  for(let i = 0; i <= N; i++){
    const s = -1 + 2*i/N, [px, pz] = mid(s), [qx, qz] = mid(Math.min(1, s + 0.05)), l = Math.hypot(qx-px, qz-pz) || 1, nx = -(qz-pz)/l, nz = (qx-px)/l;
    const ends = 1.5*Math.pow(Math.abs(s), 9), wave = 0.16 + 0.22*Math.max(0, Math.sin(s*7 + vary*20));
    rings.push([-1, -0.5, 0, 0.5, 1].map(e => { const ax = px + nx*e*0.95, az = pz + nz*e*0.95; return [ax, top(ax, az) + 0.14 + wave*(1 - e*e*0.6) + ends*(1 - e)*0.5, az]; }));
  }
  cvLoft(M, rings, m.strap, null, turn);
  const [bx, bz] = mid(off/hw), by = top(bx, bz) + 0.62;
  cvBox(M, bx, by, bz, 3, 0.62, 2.1, 0.26, m.metal, {turn}); cvBox(M, bx + 0.3, by + 0.33, bz, 1.6, 0.16, 1.5, 0.07, m.arm, {turn});
}
/* The cushion you sit on. Returns the height of its top anywhere on it. */
function cvCushion(M, x, w, deep, y, o){
  const zc = -deep/2 - 0.1, k = 7, kt = 5, up = o.up || 2.7, hw = w/2;
  const d = (a, b) => 0.3*Math.pow(Math.abs(a)/hw, 4) - 0.5*Math.exp(-Math.pow(a/(hw*0.62), 2) - Math.pow((b + 1)/(deep*0.3), 2)) - Math.pow(Math.max(0, b - deep*0.22), 2)*0.04;
  const rise = z => -(z - zc)*0.06;
  cvPad(M, {w, h:deep, front:up, back:o.down || 2.2, k, kt, arch:0.26, foot:0.08, nx:10, ny:10, mats:[cvSewn(o.mat, o.sew || "seat")], d, turn:o.turn, welt:o.welt,
    put:p => [x + p[0], y + p[2] + rise(zc - p[1]), zc - p[1]]});
  return (ax, az) => { const a = ax - x, b = zc - az, e = cvFull(Math.min(1, a/hw), k)*cvFull(Math.max(-1, Math.min(1, b/(deep/2))), kt); return y + up*e + d(a, b)*Math.min(1, e*1.25) + rise(az); };
}
function cvEconSeat(M, x, slim, screen, vary){
  const m = CV_MAT, T = slim ? 1.9 : 3.2, yc = 31.3, lean = p => { p[2] += Math.max(0, p[1] - 17)*0.23; return p; };
  const top = cvCushion(M, x, 17.8, 18.8, 15.4, {mat:m.cushion, up:slim ? 2.3 : 3.1, down:slim ? 1.6 : 2.4});
  // the back: a dark band at the waist, the cover, and a cap over the top
  const cap = 7.4, waist = -8.6, shape = (a, b) => { const u = a/8.8;
    return 1.15*Math.exp(-Math.pow((b + 8.5)/5, 2))*(1 - 0.45*u*u) + 0.55*Math.pow(Math.abs(u), 5)*(1 - cvSmooth(4, 9, b)) - 0.5*Math.exp(-Math.pow((b + 0.5)/6, 2) - u*u*2.4)
      - 0.32*Math.exp(-Math.pow((b - waist)/0.42, 2)) + (slim ? 0.85*cvSmooth(cap, cap + 2.6, b) - 0.4*Math.exp(-Math.pow((b - cap)/0.42, 2)) : 0); };
  const put = p => lean([x + p[0]*(1 - 0.05*cvSmooth(-2, 14, p[1])), yc + p[1], -p[2]]);
  cvPad(M, {w:17.6, h:33, front:T, back:0.5, k:7, kt:11, arch:0.66, foot:0.1, nx:12, ny:18, cuts:slim ? [waist, cap] : [waist], d:shape, put,
    mats:slim ? [m.cushion, cvSewn(m.fabric, "swept"), cvSewn(m.accent, "head")] : [m.cushion, cvSewn(m.fabric, "tucks")], welt:[0.26, m.piping]});
  if(!slim) cvWings(M, 16.4, 7.6, {wing:m.cushion, edge:m.piping, put:p => put([p[0], p[1] + 11.6, p[2] + T + 0.35])});
  cvBelt(M, x, 8, top, vary);
  // behind it: a moulded shell with a screen, a pocket and a table let into it
  const rear = (y, z) => p => lean([x + p[0], y + p[1], z + p[2]]), part = (y, w, h, z, dep, mat, o) => cvPad(M, Object.assign({w, h, front:dep, k:16, kt:12, arch:0.3, foot:0.3, nx:4, ny:3, mats:[mat], put:rear(y, z)}, o));
  part(31.6, 16.9, 31.6, 0.4, 1.1, m.shell, {k:9, kt:14, arch:0.66, foot:0.1, nx:6, ny:8});
  if(cvLod < 2){ part(38.9, 14.2, 12.6, 1.3, 0.35, m.tray, {arch:0.34}); part(34.1, 12, 1.7, 1.5, 0.3, m.dark);
    cvBox(M, x - 2.2, 34.6, 1.9, 6, 2.4, 0.12, 0.05, m.card, {fn:lean}); cvBox(M, x + 2.6, 34.5, 2, 5.6, 2, 0.12, 0.05, m.accent, {fn:lean}); }
  if(cvLod < 3) part(28.4, 15.4, 8, 1.35, 0.8, m.tray, {welt:[0.1, m.dark]});
  if(cvLod < 2){ part(28.8, 2.9, 2.9, 2, 0.3, m.shell, {arch:1, foot:1}); cvBox(M, x, 28.8, 2.5, 0.6, 2, 0.5, 0.22, m.metal, {fn:lean}); }
  if(cvLod < 3) part(20, 14.6, 6.6, 0.9, 0.7, m.dark);
  if(screen) cvScreen(M, x, 40.2, 1.75, 12.2, 7.4, null, lean);
}
/* A screen set in the back of something: a dark frame and a lit picture. */
function cvScreen(M, x, y, z, w, h, turn, fn){
  const put = p => { const q = [x + p[0], y + p[1], z + p[2]]; if(fn) fn(q); return q; };
  cvPad(M, {w, h, front:0.55, k:26, kt:20, arch:0.2, foot:0.2, nx:3, ny:3, mats:[CV_MAT.dark], put, turn});
  const a = w/2 - 0.55, b = h/2 - 0.55, f = z + 0.6;
  cvQuad(M, [[x-a, y-b, f], [x+a, y-b, f], [x+a, y+b, f], [x-a, y+b, f]], CV_MAT.picture, CV_PIC.screen, turn, fn);
}
/* The wide seat: a recliner on a closed base, with a leg rest. */
function cvWideSeat(M, x, w, o){
  const m = CV_MAT, turn = o.turn, hw = w/2, tweed = o.bare, body = tweed ? m.tweed : m.leather, sew = tweed ? "tweed" : o.sew || "swept", H = tweed ? 31 : 34.5, yc = tweed ? 31.4 : 33.6, T = 3.6, cap = 6.6;
  const lean = p => { p[2] += Math.max(0, p[1] - 18)*0.25; return p; };
  cvBox(M, x, 6.2, -9, w - 1, 11, 17, 1, m.dark, {turn});
  const top = cvCushion(M, x, w, 20.8, 15.6, {mat:tweed ? m.tweed : m.cushion, sew:tweed ? "tweed" : "seat", up:3.4, down:3, turn, welt:[0.2, m.piping]});
  cvPad(M, {w:w - 1.4, h:11.6, front:1.9, back:1, k:6, kt:4, arch:0.3, foot:0.34, nx:8, ny:8, mats:[cvSewn(tweed ? m.tweed : m.cushion, tweed ? "tweed" : "none")], turn,
    put:p => [x + p[0], 9.4 + p[1], -20.4 - p[2] - (p[1])*0.12]});
  const put = p => lean([x + p[0]*(1 - 0.04*cvSmooth(0, 16, p[1])), yc + p[1], -p[2] - 0.4]);
  cvPad(M, {w, h:H, front:T, back:2.2, k:6, kt:9, arch:tweed ? 0.93 : 0.42, foot:0.1, nx:12, ny:18, cuts:tweed ? [cap] : [], mats:[cvSewn(body, sew), ...(tweed ? [cvSewn(m.accent, "head")] : [])], turn, put, welt:[0.3, m.piping],
    d:(a, b) => { const u = a/hw; return 1.3*Math.exp(-Math.pow((b + 9)/5.5, 2))*(1 - 0.5*u*u) + 1.5*Math.pow(Math.abs(u), 5)*(1 - 0.5*cvSmooth(0, 14, b)) - 0.5*Math.exp(-Math.pow((b - 1)/6, 2) - u*u*2.2) + (tweed ? 2.2*cvSmooth(cap - 0.2, cap + 2.2, b)*(1 - 0.35*u*u) - 0.7*Math.exp(-Math.pow((b - cap)/0.5, 2)) : 0); }});
  if(!tweed) cvWings(M, w*0.96, 8.8, {wing:m.leather, turn, put:p => put([p[0], p[1] + 12.6, p[2] + T + 0.2])});
  cvBelt(M, x, hw - 0.8, top, o.vary || 0.4, turn);
  if(o.shell){
    // One sheet, bent round behind the seat and forward either side of the head.
    const H = o.top || 52, b = hw + 1.2, R = 4, foot = p => { p[2] -= 5.5*Math.max(0, Math.min(1, (36 - p[1])/26)); };   // in at the foot, for the knees behind
    const bend = p => {
      const s = p[0] - x, a = Math.abs(s), t = p[2] - 7.4, g = Math.sign(s), low = b - R;
      if(a > low){ const e = a - low, q = Math.min(Math.PI/2, e/R), f = Math.max(0, e - R*Math.PI/2);
        p[0] = x + g*(low + (R + t)*Math.sin(q)); p[2] = 7.4 - R + (R + t)*Math.cos(q) - f;
        if(p[1] > 30) p[1] -= (p[1]-30)/(H-26)*f*0.55; }
      p[2] += Math.max(0, p[1]-24)*0.05; foot(p); };
    cvBox(M, x, H/2 + 4, 7.4, 2*(b + 13), H - 8, 1.3, 0.6, m.suite, {turn, n:[34,12,1], fn:bend});
    cvBox(M, x, H + 0.15, 7.4, 2*(b + 12.6), 0.7, 1.7, 0.32, m.trim, {turn, n:[34,1,1], fn:bend});
    if(o.screen) cvScreen(M, x, 39, 8.9, 15.6, 9.6, turn);
    cvBox(M, x, 26, 8.5, 16, 9, 0.9, 0.4, m.dark, {turn, n:[1,4,1], fn:foot});
  } else if(!o.bare){
    const rear = (y, z) => p => lean([x + p[0], y + p[1], z + p[2]]);
    cvPad(M, {w:w - 0.4, h:33, front:1.6, k:9, kt:12, arch:0.42, foot:0.1, nx:6, ny:8, mats:[m.suite], turn, put:rear(33, 1.6), welt:[0.22, m.trim]});
    if(o.screen) cvScreen(M, x, 41, 3.2, w > 20 ? 15 : 13, w > 20 ? 9.2 : 8, turn, lean);
    cvPad(M, {w:w*0.76, h:8.4, front:0.8, k:14, arch:0.3, foot:0.3, nx:3, ny:3, mats:[m.dark], turn, put:rear(24, 2.9)});
  }
}
/* A group of seats bolted together: `n` of them in one design. */
/* A wide seat and its share of the armrests, in inches. Two a side fill the space
   economy puts three in, so the consoles between them are broad. A body too
   narrow for that (`B`, `n` across) shares out what there is beside the aisle.
   The end consoles stand 1.2 in proud of their share, on both sides. */
const cvWideSpare = (B, n, u) => 2*B.W - 4.8 - Math.max(17.5, B.aisle - 2) - n*u;
function cvWideUnit(style, B, n){
  const want = style.cabin === "F" ? 30 : 28.4;
  return B ? Math.min(want, cvWideSpare(B, n, 0)/n) : want;
}
function cvGroup(style, n, slim, screen, vary, each){
  const M = cvMesh(), m = CV_MAT, v = i => (0.37 + (vary || 0)*0.29 + i*0.413) % 1;
  if(style.kind === "standard"){
    const w = n*CV_UNIT + 1.8, xs = Array.from({length:n}, (_, i) => (i - (n-1)/2)*CV_UNIT);
    xs.forEach((x, i) => cvEconSeat(M, x, slim, screen, v(i)));
    for(let i = 0; i <= n; i++){
      const x = (i - n/2)*CV_UNIT, end = i === 0 || i === n, out = i ? 1 : -1;
      const droop = p => { const f = Math.max(0, -p[2] - 11.5); p[1] -= f*f*0.06; };
      cvBox(M, x, 24.1, -8.4, 1.7, 1.7, 15.4, 0.7, m.arm, {n:[1,1,10], fn:droop});
      cvBox(M, x, 25.3, -9, 2.2, 1.2, 14.6, 0.58, m.cap, {n:[1,1,10], k:3, fn:droop});
      if(cvLod < 3) cvBox(M, x, 20.2, -1.7, 1.5, 9.4, 2.8, 0.7, m.arm);
      // the end of the row is closed in by a panel that sweeps back to the leg
      if(end) cvBox(M, x + out*0.25, 17.6, -8.6, 1.2, 12.6, 15.4, 0.55, m.arm, {n:[1,8,8], fn:p => { const t = Math.max(0, (23.6 - p[1])/12), f = Math.max(0, -p[2] - 3)/13; p[2] += t*t*f*8.5; }});
      else if(cvLod < 3) cvBox(M, x, 16.4, -6.5, 1.1, 4, 11.5, 0.5, m.dark);
    }
    if(cvLod < 3) for(const z of [-4.5, -13.5]) cvBox(M, 0, 12.2, z, w - 3, 1.7, 1.7, 0.8, m.metal);
    if(cvLod < 3) cvBox(M, 0, 4.4, -15.6, w - 6, 0.9, 0.9, 0.42, m.metal);      // keeps the bag under the seat ahead
    for(const x of n > 1 ? [-w*0.27, w*0.27] : [0]){
      cvBox(M, x, 6.4, -3, 1.5, 12, 2, 0.6, m.metal, {n:[1,3,1], fn:p => { p[2] += (12.4 - p[1])*0.28; }});
      cvBox(M, x, 6.4, -14, 1.5, 12, 1.8, 0.6, m.metal, {n:[1,3,1], fn:p => { p[2] -= (12.4 - p[1])*0.1; }});
      if(cvLod < 3) cvBox(M, x, 0.7, -7, 1.7, 1.2, 22, 0.4, m.metal);
    }
  } else {
    const club = style.cabin === "F", u = each || cvWideUnit(style), w = Math.min(style.wide, u - 4), arm = u - w;
    for(let i = 0; i < n; i++) cvWideSeat(M, (i - (n-1)/2)*u, w, {screen, shell: style.id === "shell", sew: style.id === "shell" ? "channels" : "swept", vary: v(i)});
    for(let i = 0; i <= n; i++){
      const x = (i - n/2)*u, mid = i > 0 && i < n, aw = mid ? arm - 0.6 : arm*0.62, ax = mid ? x : x + (i ? -1 : 1)*(arm - aw)/2;
      const slope = p => { if(p[1] > 19) p[1] -= Math.max(0, -p[2] - 13)*0.16; };
      cvBox(M, ax, 15.6, -10.2, aw, 18, 20.6, 0.8, m.suite, {n:[1,6,8], fn:slope});
      cvBox(M, ax, 13.2, -10.3, aw + 0.35, 1.7, 21, 0.4, m.trim); cvBox(M, ax, 6.4, -9.8, aw - 0.3, 12, 19, 0.7, m.dark);
      if(mid && club){ cvBox(M, ax, 25.2, -8.4, aw + 0.2, 1.7, 17, 0.7, m.cap, {k:3, n:[1,1,8], fn:slope});
        cvBox(M, ax, 23.4, -20.4, aw + 5, 0.9, 5.8, 0.42, m.stone, {k:3}); cvBox(M, ax, 22.7, -20.4, aw + 5.3, 0.7, 6.1, 0.32, m.trim); }
      else cvBox(M, ax, 25.2, -9.4, aw + 0.1, 1.8, 18.4, 0.8, m.cap, {k:3, n:[1,1,8], fn:slope});
    }
  }
  return M;
}
/* A lie-flat suite on the right side, set at an angle so its foot is at the
   aisle. x runs from the aisle edge (0) to the wall (`band`), z from the front of
   its row. The angle is the one that finds a 74 in bed in the space there is, so
   a narrower body turns its suites further forward. Neighbours share a wall and
   stand one pitch apart. Returns how the suite is turned as well as its shape.

   Turned like this, a suite leans past the end of its row at the window. The
   layout keeps SEAT_KIND.lieflat.runout for that behind the last one, so the seat
   stands against the forward wall, straight behind its footwell, with the table
   on the other side. Of the last suite only the table's corner would go past, and
   it stops at the wall there, as the first one stops at the wall ahead. */
const CV_SHIFT = -9;                                    // how far ahead of its row a suite starts at the aisle
function cvSuiteAt(band){
  const sn = Math.max(0.5, Math.min(0.86, band/72)), cs = Math.sqrt(1 - sn*sn);
  // own axes: z from the head (0) toward the aisle (negative), x from the forward
  // wall aft. A turn and a mirror, so nothing is stretched.
  return {sn, cs, a: Math.asin(sn), turn: (p, dir) => dir ? [-p[0]*cs + p[2]*sn, p[1], p[0]*sn + p[2]*cs]
    : [band + p[2]*sn - p[0]*cs, p[1], CV_SHIFT + band*cs/sn + p[2]*cs + p[0]*sn]};
}
const cvSuiteSeat = (S, pitch) => { const wide = pitch*S.sn, w = Math.min(21, wide - 5), x = 3.4 + w/2;
  return {wide, w, x, z: (x - w/2)*S.cs/S.sn - 8.5}; };
/* `from` and `to` are where the suite must stop, front and back, when there is a
   wall there and no neighbour. */
function cvSuite(band, pitch, door, screen, from, to){
  const M = cvMesh(), m = CV_MAT, S = cvSuiteAt(band), {sn, cs} = S, cot = cs/sn, high = door ? 50 : 45, ledge = 32.6;
  const {wide, w, x: sx, z: sz} = cvSuiteSeat(S, pitch), long = band/sn, z0 = from === undefined ? -1e9 : from, z1 = to === undefined ? 1e9 : to;
  const keep = p => { p[2] = Math.max(z0, Math.min(z1, p[2])); return p; };
  const turn = (p, d) => d ? S.turn(p, d) : keep(S.turn(p)), foot = (p, d) => { const q = turn(p, d); if(!d) q[0] = Math.max(q[0], 2.3); return q; };
  const box = (x, y, z, w, h, d, r, mat, o) => cvBox(M, x, y, z, w, h, d, r, mat, Object.assign({turn}, o));
  const pad = (w, h, front, o) => cvPad(M, Object.assign({w, h, front, k:9, kt:9, arch:0.3, foot:0.3, nx:8, ny:8, turn}, o));
  // The walls either side. Below the windows each runs right to the side of the
  // aircraft. Above, it is tall at the aisle and stops 7 in short of the window in a
  // round corner, so both of a suite's windows can be seen past the headrest.
  for(const x of [1.2, wide - 0.8]){
    const win = x*cot, a = win - (door ? 9 : 7), b = win - 28, c = win - long + 1.5, top = high + 1.4, R = door ? 18 : 11;
    const round = p => { const e = p[2] - (a - R), u = p[1] - (top - R), l = Math.hypot(e, u); if(e > 0 && u > 0 && l > R){ p[2] -= e - e/l*R; p[1] -= u - u/l*R; } };
    box(x, ledge/2, win - long/2 + 1, 2.4, ledge, long - 1, 1.1, m.suite);
    box(x, (ledge - 0.8 + top)/2, (a + b)/2, 2.5, top - ledge + 0.8, a - b, 0.9, m.panel, {k:3, n:[1,10,12], fn:round});
    box(x, (ledge - 2 + high)/2, (b + c)/2, 2.4, high - ledge + 2, b - c, 1.1, m.suite, {k:3});
    box(x, high, (b + c)/2, 0.5, 0.3, b - c - 2, 0.12, m.trim);
  }
  // a low surround curved round behind the seat, and the ledge between it and the
  // side of the aircraft, under the windows
  { const cx = wide/2 + 0.2, rx = wide/2 - 3.4, zc = sz + 1.5, rz = 10.5, N = [32, 20, 10, 8][cvLod], rings = [], rim = [], tris = [], h = ledge + 0.7;
    for(let i = 0; i <= N; i++){
      const t = Math.PI*i/N, c = Math.cos(t), s = Math.sin(t), X = cx + rx*Math.sign(c)*Math.pow(Math.abs(c), 0.7), Z = zc + rz*Math.pow(Math.max(0, s), 0.8);
      const l = Math.hypot(c, s*0.8) || 1, nx = c/l, nz = s*0.8/l;
      rings.push([[0,14],[0,h-1.2],[.35,h-.35],[1,h],[1.65,h-.35],[2,h-1.2],[2,14]].map(([o, y]) => [X + nx*o, y, Z + nz*o]));
      const px = X + nx*1.6, pz = Z + nz*1.6; rim.push([px, ledge, pz], [px, ledge, Math.max(pz, px*cot + 3)]); }
    cvLoft(M, rings, m.suite, null, turn);
    for(let i = 0; i < N; i++){ const a = i*2; tris.push([a, a+2, a+3], [a, a+3, a+1]); }
    cvAdd(M, rim, tris, m.suite, null, turn); }
  cvWideSeat(M, sx, w, {turn: (p, d) => turn(d ? p : [p[0], p[1], p[2] + sz], d), bare: true, vary: 0.55});
  // a side table by the elbow, from the shell to the knee, with a lamp at its head
  const tx0 = sx + w/2 + 2.3, tw = wide - 2.4 - tx0;
  if(tw > 3){
    const tx = tx0 + tw/2, head = sz + 9, tl = 27, tz = head - tl/2;
    box(tx, 12.4, tz, tw, 24.4, tl, 1.2, m.suite, {k:3}); box(tx, 24.6, tz, tw + 0.35, 0.6, tl + 0.4, 0.28, m.trim); box(tx, 25.3, tz, tw + 0.1, 0.9, tl, 0.42, m.wood, {k:3});
    { const q = Math.min(tw - 0.6, 6.4); box(tx, 25.8, tz - tl*0.2, q, 0.36, q, q*0.49, m.stone, {k:4}); }
    if(tw > 5){ const lz = sz - 1; box(tx, 26, lz, 2.8, 0.5, 2.8, 0.24, m.trim, {k:3}); box(tx, 29.6, lz, 0.7, 7.4, 0.7, 0.34, m.trim); box(tx, 34, lz, 3.4, 4.2, 3.4, 1.65, m.lamp, {k:4}); }
  }
  // the arm on that side, for the elbow and the belt
  box(sx + w/2 + 1.1, 22.8, sz - 9, 2, 3.2, 17, 0.95, m.cap, {k:3});
  // where the feet go: a padded shelf in a recess, with the screen over it. Its
  // after corner just reaches the side to the aisle, and in a body too narrow for
  // that it is cut off there.
  const fw = Math.min(17.4, wide*0.5), fx = 2.4 + fw/2, fz = Math.min(-long*0.7, (3.2 - band)/sn + (2.4 + fw)*cot), at = {turn: foot};
  pad(fw - 2.4, 14.6, 1.7, {back:1.6, k:6, kt:5, mats:[cvSewn(m.tweed, "none")], welt:[0.16, m.piping], turn:foot, put:p => [fx + p[0], 15 + p[2], fz + 9.2 + p[1]]}); box(fx, 6.6, fz + 9, fw - 3.4, 13, 14, 1, m.dark, at);
  box(fx, 23.6, fz + 6, fw, 1.2, 12, 0.55, m.stone, {k:3, turn:foot}); box(fx, 22.8, fz + 6, fw + 0.2, 0.5, 12.2, 0.24, m.trim, at);
  const room = band > 34;                               // a regional jet's half has none for a panel past the feet
  if(room) box(fx, 33, fz + 0.6, fw, 20, 1.5, 0.7, m.suite, {k:3, n:[8,1,1], turn:foot});
  if(screen && room){
    const a = fw/2 - 0.9, b = a*0.6, y = 34, f = fz + 2.35;
    box(fx, y, fz + 1.7, a*2 + 0.9, b*2 + 0.9, 1.1, 0.5, m.dark, {k:3});
    // the suite is a mirror image of how it is drawn here, and so is its screen
    cvQuad(M, [[fx+a, y-b, f], [fx-a, y-b, f], [fx-a, y+b, f], [fx+a, y+b, f]], m.picture, CV_PIC.screen, turn);
  }
  // the aisle side, square to the aisle, with the way in at its after end. Its
  // ends are rounded off, and it wears a line of the airline's colour.
  const gap = Math.min(20, pitch*0.45), run = pitch - gap, ah = door ? high - 2 : 41;
  const leaf = (x, a, z, h, t) => { a = Math.max(a, z0); z = Math.min(z, z1); const d = z - a, c = (a + z)/2; if(d < 3) return;
    cvBox(M, x, h/2 + 0.5, c, t, h - 1, d, t*0.49, m.suite, {n:[1,3,4], k:4});
    if(d > 6){ cvBox(M, x, (h - 5)/2 + 1.4, c, t + 0.14, h - 7.4, d - 2.6, 0.07, m.wood); cvBox(M, x, h - 5.4, c, t + 0.2, 0.55, d - 2.4, 0.09, m.stripe); cvBox(M, x, 11, c, t + 0.24, 0.5, d - 2.4, 0.1, m.trim); }
    for(const e of [-1, 1]) cvBox(M, x, h/2, c + e*(d/2 - 1.1), t + 0.2, h - 2.4, 0.5, 0.09, m.trim);
  };
  leaf(1.1, CV_SHIFT, CV_SHIFT + run, ah, 2.1);
  if(door){ leaf(2.7, CV_SHIFT + run - gap*0.06, CV_SHIFT + run + gap*0.66, ah - 0.8, 1.1);
    cvBox(M, 1.9, 31, CV_SHIFT + run + gap*0.56, 0.9, 7, 1.3, 0.42, m.trim, {k:3}); }
  // The three-sided spaces left at each end of the cabin are lockers: a lid, and
  // a side to the aisle. `line` is where a wall of the suite crosses a given z.
  const line = (x, z) => band + (z - CV_SHIFT - band*cot - x*sn)/cs*sn - x*cs, lid = (pts, y) => { const n = pts.length, up = Math.sign(pts.reduce((k, p, i) => { const q = pts[(i+1)%n]; return k + p[0]*q[1] - q[0]*p[1]; }, 0));
    cvAdd(M, pts.map(p => [p[0], y, p[1]]), Array.from({length:n-2}, (_, i) => up > 0 ? [0, i+2, i+1] : [0, i+1, i+2]), m.suite); };
  if(from !== undefined) lid([[line(0, z0), z0], [band + 1.4, z0], [band + 1.4, z0 + (band + 1.4 - line(0, z0))*cot]], 31);
  if(to !== undefined && to > CV_SHIFT + pitch + 3){ lid([[0.4, CV_SHIFT + pitch], [line(wide, z1), z1], [0.4, z1]], ah - 1.6); leaf(1.1, CV_SHIFT + pitch - 1, z1, ah, 2.1); }
  return M;
}

/* -- the cabin round them -- */
function cvWallProfile(B){
  const w = B.W, s = B.H/86;
  return [[.93,0],[.965,8],[.985,18],[.997,30],[1,41],[.985,52],[.945,61],[.87,69],[.76,75.5],[.62,80],[.46,83.2],[.24,85.3],[0,86]].map(([x, y]) => [x*w, y*s]);
}
function cvBinProfile(B){
  const w = B.W, s = B.H/86;
  return [[.95,62.4],[.8,63.2],[.62,64.4],[.545,65.6],[.5,67.6],[.475,70.6],[.465,74],[.47,77.4],[.49,80],[.52,81.6],[.6,81.4]].map(([x, y]) => [x*w, y*s]);
}
/* Smooth a profile: more points on the same curve, so its shading is even. */
function cvFine(p){
  const out = [];
  for(let i = 0; i < p.length - 1; i++){
    const a = p[Math.max(0, i-1)], b = p[i], c = p[i+1], d = p[Math.min(p.length-1, i+2)];
    for(let k = 0; k < 4; k++){ const t = k/4, f = j => 0.5*(2*b[j] + (c[j]-a[j])*t + (2*a[j]-5*b[j]+4*c[j]-d[j])*t*t + (3*b[j]-a[j]-3*c[j]+d[j])*t*t*t);
      out.push([f(0), f(1)]); }
  }
  out.push(p[p.length-1]); return out;
}
function cvTube(M, prof, z0, z1, sign, mat){
  let s = 0; const len = prof.map((p, i) => s += i ? Math.hypot(p[0]-prof[i-1][0], p[1]-prof[i-1][1]) : 0);
  const ring = z => prof.map(p => [p[0]*sign, p[1], z]);
  cvLoft(M, [ring(z0), ring(z1)], mat, [...len.map(l => [z0, l]), ...len.map(l => [z1, l])]);
}
/* One window: a moulded surround standing off the wall, and the pane. On the
   right wall, facing in. */
function cvWindow(){
  const M = cvMesh(), N = [36, 28, 16, 12][cvLod], a = 4.7, b = 6.7;
  const at = (i, g, dep) => { const t = i/N*2*Math.PI, c = Math.cos(t), s = Math.sin(t), e = 0.62;
    return [-dep, CV_WINY + (b+g)*Math.sign(s)*Math.pow(Math.abs(s), e), (a+g)*Math.sign(c)*Math.pow(Math.abs(c), e)]; };
  const ring = (g, d) => Array.from({length:N+1}, (_, i) => at(i, g, d));
  cvLoft(M, [ring(3.4, 0.05), ring(2.7, 0.6), ring(1.7, 0.85), ring(0.7, 0.75), ring(0.1, 0.35), ring(-0.1, 0.12)], CV_MAT.panel);
  const pts = [[-0.1, CV_WINY, 0], ...ring(0, 0.1)], tris = [];
  for(let i = 1; i <= N; i++) tris.push([0, i, i+1]);
  cvAdd(M, pts, tris, CV_MAT.window, pts.map(p => [p[2]/a, (p[1]-CV_WINY)/b]));
  return M;
}
/* The strip over a row's heads: two reading lights, air, and the signs. */
function cvOverhead(B, n){
  const M = cvMesh(), y = 63.4*B.H/86, c = B.W*0.72;
  cvBox(M, c, y, 0, Math.min(15, B.W*0.24), 0.9, 8, 0.4, CV_MAT.tray);
  for(let i = 0; i < n; i++) cvBox(M, c + (i - (n-1)/2)*3.6, y - 0.5, -1.6, 1.7, 0.5, 1.7, 0.24, CV_MAT.lamp);
  if(cvLod < 3) for(let i = 0; i < n; i++) cvBox(M, c + (i - (n-1)/2)*3.6, y - 0.6, 1.8, 1.3, 0.9, 1.3, 0.4, CV_MAT.dark);
  return M;
}

/* What a bulkhead or the end of a galley wears on its two faces: a kick plate, a
   thin line of the airline's colour, and a metal guard down the aisle corner.
   They lie almost flat on it, so they look right from as close as you can get.
   `t` is half its thickness, and the aisle is toward -s. */
function cvFace(M, w, t, s, top){
  for(const e of [-1, 1]){
    cvBox(M, 0, 3.1, e*t, w - 0.8, 5.8, 0.24, 0.1, CV_MAT.tray); cvBox(M, 0, 6.3, e*t, w - 0.8, 0.35, 0.36, 0.12, CV_MAT.trim);
    cvBox(M, s*2.5, 34, e*t, w - 7, 0.7, 0.2, 0.08, CV_MAT.stripe);
    cvBox(M, -s*(w/2 - 0.35), (top - 8)/2, e*(t - 0.2), 1, top - 8, 0.7, 0.3, CV_MAT.trim, {k:3, n:[1,16,1]}); }
}

/* Everything in one aircraft: which shapes, and where each stands. Kept apart
   from the drawing so a test can count the seats without a graphics card. */
function cvScene(f, L){
  const g = f.geom || {}, ab = L.abreast.Y || 6, B = CV_BODY[ab] || CV_BODY[ab > 6 ? 6 : 3];
  const [nl, nr] = smSplit(ab), bandL = nl*CV_UNIT + 1.8, bandR = nr*CV_UNIT + 1.8;
  const gap = Math.max(0.6, (2*B.W - bandL - bandR - B.aisle)/2), mid = (bandL - bandR)/2;
  const len = Math.min(CABIN_IN[1], Math.max(CABIN_IN[0], L.cabinLength)), sets = new Map(), seats = [];
  // Shapes are kept by name from one aircraft to the next. A seat is the same
  // seat anywhere, but the room is this one's, so its parts carry its size.
  const own = "@" + JSON.stringify([ab, len, g.monuments || []]);
  const put = (key, make, x, y, z, flip, seed, cast) => {
    if(/^(over|room|bins|unit|end|divide|door|sign)/.test(key)) key += own;
    if(!sets.has(key)) sets.set(key, {key, make, at: [], cast: cast !== false, many: false});
    sets.get(key).at.push(x, y, z, (flip ? -1 : 1)*(1 + (seed || 0)));
  };
  const slim = seatStyleOf(g, "Y").id === "slim", seen = {}, walls = [];
  // A bulkhead stands where First ends. The one ahead of a cabin takes the place
  // of the seat backs that would be there, so its front row has the same room.
  const back = {standard: 4, recliner: 4.6, lieflat: 0};
  let drawn = 0;
  for(const [ri, r] of L.rows.entries()){
    const st = seatStyleOf(g, r.c), scr = hasScreens(g, r.c), [l, rt] = smSplit(r.abreast);
    const left = Math.min(l, r.seats), right = r.seats - left;
    let ends = null;                                     // where the seats stop either side of the aisle
    if(st.kind === "lieflat"){
      const was = L.rows[ri-1], next = L.rows[ri+1], first = !was || was.x + was.pitch < r.x - 1, end = r.x + r.pitch;
      const last = !next || next.kind !== "lieflat" || next.x > end + 1;
      // what is behind the last suite: a unit or a door, or the next cabin's wall
      const stop = last ? Math.min(...L.blockers.map(k => k.a >= end - 1 ? k.a + 0.6 : 1e9), next && next.kind !== "lieflat" ? next.x - back[next.kind] - 1.2 : 1e9, end + 16, len + 0.6) : 0;
      const a = first ? -0.6 : undefined, z = last ? stop - r.x : undefined;
      if(last && next && next.kind !== "lieflat" && !L.blockers.some(k => k.a >= end - 1 && k.a <= next.x)) walls.push([stop + 0.6, 0, 0, 1]);
      const make = b => () => cvSuite(b, r.pitch, st.id === "door", scr, a, z);
      for(const [n, band, side, i0] of [[left, bandL, -1, 0], [right, bandR, 1, 1]]) if(n){
        const b = band + gap - 1.5, x = side*(B.W - 1.5 - b);
        put(`suite${st.id}${b.toFixed(1)}p${r.pitch}s${+scr}${first ? "a" : ""}${last ? "z" + z.toFixed(1) : ""}`, make(b), x, 0, r.x, side < 0); drawn++;
        // the passenger's eyes: at the headrest, looking down the bed
        const S = cvSuiteAt(b), q = cvSuiteSeat(S, r.pitch), e = S.turn([q.x, 45, q.z - 2]);
        seats.push({id: r.num + smLetter(r.abreast, i0), row: r, i: i0, eye: [x + side*e[0], 45, r.x + e[2]], yaw: Math.PI + side*S.a*0.96});
      }
    } else {
      const edge = {};
      const std = st.kind === "standard", u = std ? CV_UNIT : cvWideUnit(st, B, r.abreast);
      const z = r.x + r.pitch - (std ? 8.4 : 9.6);
      for(const [n, full, band, side, i0] of [[left, l, bandL, -1, 0], [right, rt, bandR, 1, l]]) if(n){
        const w = k => k*u + (std ? 1.8 : 0), c = side*(B.W - gap - band/2);
        // a short row keeps the seats nearest seat A's side, as the seatmap does
        const x = (std ? w(full) > band ? side*(B.W - gap - w(full)/2) : c : side*(B.W - 1.2 - Math.min(Math.max(0, band - w(full))*0.3, cvWideSpare(B, r.abreast, u)/2) - w(full)/2)) - (w(full) - w(n))/2;
        if(n === full) edge[side] = Math.abs(x) - w(full)/2;
        // three sets of each, so the belts do not all lie the same way
        const v = (r.num*2 + (side > 0)) % 3; put(`${st.id}${n}${std ? slim ? "s" : "" : "u" + u.toFixed(1)}${+scr}v${v}`, () => cvGroup(st, n, slim, scr, v, u), x, 0, z); drawn += n;
        for(let k = 0; k < n; k++){
          const i = i0 + k, win = i === 0 || i === r.abreast - 1;
          seats.push({id: r.num + smLetter(r.abreast, i), row: r, i, eye: [x + (k - (n-1)/2)*u, 46.5, z - 3.5], yaw: Math.PI - (win ? side*0.42 : 0)});
        }
      }
      if(edge[1] !== undefined && edge[-1] !== undefined) ends = edge;
    }
    for(const side of [-1, 1]) if(!(ab === 3 && side < 0)){
      const n = side < 0 ? left : right; if(n) put(`over${n}`, () => cvOverhead(B, n), side < 0 ? mid*0 : 0, 0, r.x + r.pitch - 14, side < 0, 0, false); }
    if(!seen[r.c]) seen[r.c] = {a: r.x, mid: ends ? (ends[1] - ends[-1])/2 : mid}; seen[r.c].z = r.x + r.pitch;
  }

  const after = L.rows.find(r => r.c !== "F"), lastF = L.rows.filter(r => r.c === "F").pop();
  if(lastF && lastF.kind !== "lieflat" && after && after.x < lastF.x + lastF.pitch + 1) walls.push(seatStyleOf(g, "F").id === "shell" ? [after.x + 1.5, 5.5, 10, 36] : [after.x + 2, 7, 18, 46]);

  // the room: floor, walls, bins, and the lit strip above them
  put("room", () => {
    const M = cvMesh(), wall = cvFine(cvWallProfile(B)), bin = cvFine(cvBinProfile(B)), a = -2, z = len + 2;
    const cut = wall.findIndex(p => p[1] > 79.5*B.H/86);
    for(const s of [-1, 1]){
      cvTube(M, wall.slice(0, cut + 1), a, z, s, CV_MAT.wall); cvTube(M, wall.slice(cut), a, z, s, CV_MAT.ceiling);
      if(!(ab === 3 && s < 0)) cvTube(M, [[bin[bin.length-1][0]+0.5, bin[bin.length-1][1]+0.6], [B.W*0.475, 82.6*B.H/86]], a, z, s, CV_MAT.lamp);
    }
    cvQuad(M, [[-B.W*0.94, 0, a], [B.W*0.94, 0, a], [B.W*0.94, 0, z], [-B.W*0.94, 0, z]], CV_MAT.carpet, [0, 0, 1, 1]);
    for(const s of [-1, 1]){ const x = mid + s*(B.aisle/2 + 0.6); cvQuad(M, [[x - 0.35, 0.12, a], [x + 0.35, 0.12, a], [x + 0.35, 0.12, z], [x - 0.35, 0.12, z]], CV_MAT.arm, [0, 0, 1, 1]); }
    return M; }, 0, 0, 0, false, 0, false);
  put("bins", () => { const M = cvMesh(), bin = cvFine(cvBinProfile(B));
    for(const s of [-1, 1]) if(!(ab === 3 && s < 0)) { cvTube(M, bin, -2, len + 2, s, CV_MAT.bin);
      const y = v => v*B.H/86, lip = bin.filter(p => p[1] > y(65.7) && p[1] < y(67.3)).map(p => [p[0] - 0.4, p[1] - 0.2]);
      cvTube(M, lip, -2, len + 2, s, CV_MAT.trim); cvTube(M, [[B.W*0.943, y(61.9)], [B.W*0.935, y(61.6)], [B.W*0.9, y(61.8)], [B.W*0.893, y(62.4)]], -2, len + 2, s, CV_MAT.wash); }
    return M; }, 0, 0, 0);
  // what stands on the floor, kept clear of the way through to each door
  const ways = L.exits.filter(e => isFloorExit(e.type)).map(e => [e.x*len - PASSAGE_IN/2, e.x*len + PASSAGE_IN/2]);
  const units = (g.monuments || []).map(k => { let a = Math.max(0, (k.x||0)*len), z = Math.min(len, a + (k.len||0));
    for(const [p, q] of ways){ if(p <= a && q > a) a = q; else if(p < z && q >= z) z = p; }
    // A row starts where its share of the floor does, and that counts on the leaning
    // back of a seat ahead. Behind a galley there is a wall instead, so the wall is
    // drawn 9 in further forward and the front row has as much room as the rest.
    const front = L.rows.find(r => r.kind !== "lieflat" && r.x > z - 1 && r.x < z + 9);
    return [a, front ? Math.max(front.x - 9, z - (z - a)/4) : z]; }).filter(k => k[1] - k[0] > 4);
  const blocked = z => units.some(k => z > k[0] - 6 && z < k[1] + 6) || walls.some(k => Math.abs(z - k[0]) < 8.4)
    || L.exits.some(e => isFloorExit(e.type) && Math.abs(e.x*len - z) < 24);
  for(let z = CV_WIN*0.5, k = 0; z < len - 8; z += CV_WIN, k++) if(!blocked(z)) for(const s of [-1, 1]){
    const h = Math.abs(Math.sin(k*12.9898 + s*78.233)*43758.5453) % 1;         // a few shades are part way down
    put("window", cvWindow, s*(B.W - 0.35), 0, z, s < 0, h > 0.8 ? (h - 0.8)*2.6 : 0, false);
  }

  // galleys and lavatories to the ceiling either side of the aisle, a wall
  // across each end, and a divider behind First where the seats change
  const inL = mid - B.aisle/2 - 1, inR = mid + B.aisle/2 + 1;
  const block = (a, z, key) => { for(const s of [-1, 1]){
    const w = s < 0 ? B.W + inL : B.W - inR, x = s < 0 ? -B.W + w/2 : B.W - w/2;
    put(key + s, () => { const M = cvMesh(), d = z - a;
      cvBox(M, 0, B.H/2, 0, w, B.H, d, 0.4, CV_MAT.panel); cvFace(M, w, d/2, s, B.H*0.74);
      cvBox(M, -s*(w/2 + 0.1), 38, 0, 0.5, 72, Math.min(24, d*0.8), 0.2, CV_MAT.tray);
      return M; }, x, 0, (a + z)/2); } };
  units.forEach((k, i) => block(k[0], k[1], "unit" + i + "s"));
  for(const e of [0, 1]) put("end" + e, () => { const M = cvMesh(), t = e ? -1 : 1;
    cvBox(M, 0, B.H/2, 0, B.W*2, B.H, 2, 0.5, CV_MAT.panel); cvBox(M, mid, 37.5, t*1.2, 25, 75, 1, 0.6, CV_MAT.tray); cvBox(M, mid + 9, 38, t*2, 2.4, 1.2, 1.4, 0.5, CV_MAT.metal);
    return M; }, 0, 0, e ? len + 2 : -2);
  const top = 61.6*B.H/86;
  // Behind recliners a bulkhead follows their backs, stepping forward below the
  // shoulder, so the row behind has the room for its knees that the layout says.
  for(const [at, step, y0, y1] of walls) for(const s of [-1, 1]){
    const w = s < 0 ? B.W + inL : B.W - inR, x = s < 0 ? -B.W + w/2 : B.W - w/2;
    put(`divide${s}k${step}`, () => { const M = cvMesh(), round = p => { const e = 8 - (w/2 + s*p[0]), u = p[1] - (top - 8); if(e > 0 && u > 0){ const l = Math.hypot(e, u); if(l > 8){ p[0] -= -s*(e - e/l*8); p[1] -= u - u/l*8; } } };
      cvBox(M, 0, top/2, 0, w, top, 1.2, 0.3, CV_MAT.panel, {n:[16,16,1], fn:round});
      cvFace(M, w, 0.6, s, top);
      const a = Math.min(15, w*0.32), b = top - 2.4 - a*0.62; for(const t of [-1, 1]) cvQuad(M, [[-t*a, b, t*0.82], [t*a, b, t*0.82], [t*a, b + a*0.62, t*0.82], [-t*a, b + a*0.62, t*0.82]], CV_MAT.decal, CV_PIC.name);
      return step ? cvShear(M, y0, y1, -step) : M; }, x, 0, at);
  }
  for(const e of L.exits) for(const s of [-1, 1]){
    if(isFloorExit(e.type)) put("door", () => { const M = cvMesh();
      cvBox(M, 0, 37, 0, 2.6, 73, 31, 1.2, CV_MAT.panel); cvBox(M, -1.4, 52, 0, 0.8, 8, 6, 0.4, CV_MAT.dark); cvBox(M, -1.8, 34, 3, 1.6, 2, 13, 0.7, CV_MAT.metal); cvBox(M, -1.8, 12, 0, 2.6, 15, 25, 2, CV_MAT.tray);
      return M; }, s*(B.W - 1.2), 0, Math.max(17, Math.min(len - 17, e.x*len)), s < 0);
  }
  for(const e of L.exits) if(!L.exits.some(o => o !== e && o.x < e.x && (e.x - o.x)*len < 60)) put("sign", () => { const M = cvMesh();
    cvBox(M, 0, B.H - 5, 0, 11, 4.6, 1.2, 0.4, CV_MAT.dark);
    for(const t of [-1, 1]) cvQuad(M, [[-t*5, B.H-7, t*0.65], [t*5, B.H-7, t*0.65], [t*5, B.H-3, t*0.65], [-t*5, B.H-3, t*0.65]], CV_MAT.picture, CV_PIC.exit);
    return M; }, mid, 0, Math.max(6, Math.min(len - 6, e.x*len)), false, 0, false);
  for(const s of sets.values()) s.many = s.at.length > 8 || /^suite|v\d$/.test(s.key);
  const solid = [...units, ...walls.map(([z, step]) => [z - step - 0.7, z + 0.7]), ...Object.values(seen).map(k => [k.a, k.z])];
  return {sets: [...sets.values()], solid, seats, seen, drawn, B, mid, len, wing: smWingAt(L.exits)*len};
}

/* -- drawing it -- */
const CV_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aU; layout(location=3) in float aM; layout(location=4) in vec4 aI;
uniform mat4 uVP; out vec3 vW, vN, vL; out vec2 vU; flat out int vM, vK; flat out float vS; flat out vec3 vI;
void main(){ float s = aI.w < 0. ? -1. : 1.; vec3 p = aP, n = aN; p.x *= s; n.x *= s;
  vW = p + aI.xyz; vN = n; vL = aP; vK = int(aM + .5)/32; vM = int(aM + .5) - vK*32; vI = aI.xyz; vS = abs(aI.w) - 1.; vU = aU;
  if(s < 0. && vM == 12) vU.x = ${(CV_PIC.screen[0] + CV_PIC.screen[2]).toFixed(4)} - vU.x;
  gl_Position = uVP*vec4(vW, 1.); }`;
const CV_SHADOW_FS = `#version 300 es
precision highp float; void main(){}`;
const CV_FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vW, vN, vL; in vec2 vU; flat in int vM, vK; flat in float vS; flat in vec3 vI; out vec4 o;
uniform vec3 uEye, uL, uLc, uUp, uDn, uWinglet, uCove, uWash; uniform int uKind; uniform float uNight, uGlow; uniform vec4 uBody;
uniform sampler2DShadow uSh; uniform mat4 uSM; uniform sampler2D uTex, uNs; uniform vec4 uCol[${CV_FEEL.length}]; uniform vec4 uFeel[${CV_FEEL.length}];
float h1(vec3 p){ p = fract(p*.3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x + p.y + p.z)); }
float ns(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3. - 2.*f);
  vec2 t = textureLod(uNs, (i.xy + vec2(37., 239.)*i.z + f.xy + .5)/256., 0.).rg; return mix(t.x, t.y, f.z); }
float fbm(vec3 p){ return .5*ns(p) + .27*ns(p*2.1 + 3.) + .14*ns(p*4.3 + 7.) + .09*ns(p*8.7); }
// a groove across the panels every so many inches
float seam(float z, float every, float w){ float d = abs(mod(z, every) - every*.5); return smoothstep(every*.5 - w, every*.5 - w*.4, d); }
// How a cover is sewn, in the cushion's own inches: the distance to the nearest
// seam, and how far along it we are.
vec2 seams(vec2 q){
  float a = abs(q.x), d = 9., l = q.y;
  if(vK == 1){ float t = clamp((q.y + 9.)/19., 0., 1.), f = .62 + .62*t*t; d = min(min(abs(a - 1.9*f), abs(a - 5.*f)), abs(a - 5.75*f)); }
  else if(vK == 2){ float y = q.y - 3.6 + .022*a*a; d = min(abs(a - 6.3 - .012*q.y*q.y), a < 6.4 ? abs(y) : 9.); if(abs(y) < abs(a - 6.3)) l = q.x; }
  else if(vK == 3) d = abs(a - 3. - .03*q.y);
  else if(vK == 4){ d = abs(a - 1.75); d = min(d, abs(a - 4.9)); if(q.y > 9.) d = 9.; }
  else if(vK == 5){ float e = abs(a - 7.4), h = abs(mod(q.y + 1.3, 3.5) - 1.75); h = a < 7.4 && q.y < 9.5 ? 1.75 - h : 9.; d = min(e, h); if(h < e) l = q.x; }
  else if(vK == 6) d = abs(a - 6.2);
  return vec2(d, l); }
// The height of the cover: filled out between seams, puckered along them, and
// creased where it has been sat on. No two seats crease alike.
float sewn(vec2 q, float wob){ vec2 s = seams(q); float d = s.x*s.x; return -.1*exp(-d*42.) - .13*exp(-d*1.9) + .016*sin(s.y*7. + wob)*exp(-d*3.); }
float folds(vec2 q, vec2 w){
  float c = ns(vec3(w.x*.16, w.y*.62, 4.)); c = 1. - abs(c*2. - 1.); float e = ns(vec3(w.x*.5 + w.y*.32, w.y*.5 - w.x*.18, 11.)); e = 1. - abs(e*2. - 1.);
  float sat = vK == 2 ? 1. : vK == 3 ? .45 : smoothstep(4., -10., q.y)*.8 + .2;
  return sat*(.075*c*c*c + .035*e*e*e) + .14*ns(vec3(w*.24, 7.)); }
// the light the strip above the windows throws down the wall
vec3 wash(float k){ float d = max(0., 61.5*k - vW.y); return uWash*(.95*exp(-d/6.) + .34*exp(-d/22.))*step(vW.y, 62.5*k); }
vec3 sky(vec3 d){
  float h = d.y; vec3 c;
  if(uNight > 1.5){ c = mix(vec3(.007, .013, .034), vec3(.002, .003, .009), smoothstep(0., .4, h)); vec3 q = floor(d*150.); if(h > .02) c += step(.9965, h1(q))*.5*h1(q + 7.); return c; }
  if(uNight > .5){ c = mix(vec3(1.5, .62, .24), vec3(.09, .14, .36), smoothstep(-.02, .32, h)); if(h < 0.) c = mix(c, vec3(.05, .06, .13), smoothstep(0., -.12, h)); return c*.8; }
  c = mix(vec3(.78, .9, 1.05), vec3(.17, .4, .86), smoothstep(0., .55, h));
  if(h < 0.){ vec2 q = d.xz/max(-h, .02)*2.6; float n = smoothstep(.36, .72, fbm(vec3(q, 1.7))); c = mix(c, mix(vec3(.3, .46, .66), vec3(1.1, 1.12, 1.15), n), smoothstep(0., -.07, h)); }
  return c*2.5; }
void main(){
  vec3 V = normalize(uEye - vW), N = normalize(vN); if(dot(N, V) < 0.) N = -N;
  vec3 alb = uCol[vM].rgb, em = vec3(0); float rough = uFeel[vM].x, f0 = uFeel[vM].y, W = uBody.x, H = uBody.y, k = H/86.; int pat = int(uFeel[vM].z + .5);
  float ao = mix(.42, 1., smoothstep(0., 44., vW.y));
  if(vK > 0){
    vec2 q = vU, w = q + vec2((vL.x - q.x)*.9 + vI.x*.7, vI.z*.61); vec2 e = vec2(.06, 0), E = vec2(.3, 0); float wob = 3.*ns(vec3(w*.8, 2.)), h0 = sewn(q, wob), g0 = folds(q, w);
    float hx = (sewn(q + e, wob) - h0)/e.x + (folds(q + E, w + E) - g0)/E.x, hy = (sewn(q + e.yx, wob) - h0)/e.x + (folds(q + E.yx, w + E.yx) - g0)/E.x;
    vec3 px = dFdx(vW), py = dFdy(vW), a = cross(py, N), b = cross(N, px); float det = dot(px, a);
    if(abs(det) > 1e-9){ vec2 ux = dFdx(q), uy = dFdy(q); vec3 g = ((a*ux.x + b*uy.x)*hx + (a*ux.y + b*uy.y)*hy)/det; N = normalize(N - g*min(1., 1.4/max(length(g), .001))); }
    vec2 s = seams(q); float px1 = max(length(fwidth(q)), .001), near = smoothstep(.16, .05, px1);
    alb *= 1. - .5*exp(-s.x*s.x*60.)*mix(.5, 1., near);
    float th = (1. - smoothstep(.03, .06, abs(s.x - .24)))*step(.32, fract(s.y*3.6))*near; alb = mix(alb, alb*1.7 + .035, th*.75);
    alb *= .97 + .06*h1(floor(vec3(vL.x/20., vI.x, vI.z)));
  }
  if(vM == ${CV_MAT.panel} && abs(vW.x) > W*.9) em += alb*wash(k);       // round the windows, and on the doors
  if(pat == 1){ vec3 q = vL*5.5; float weave = sin(q.x*3.1)*sin(q.y*3.1 + q.z*3.1); alb *= .88 + .16*ns(vL*7.) + .06*weave; N = normalize(N + .16*(vec3(ns(q), ns(q + 9.), ns(q + 19.)) - .5)); }
  else if(pat == 2){ vec3 q = vL*3.2; N = normalize(N + .1*(vec3(ns(q), ns(q + 9.), ns(q + 19.)) - .5) + .07*(vec3(ns(vL*.7), ns(vL*.7 + 5.), ns(vL*.7 + 11.)) - .5)); alb *= .94 + .1*ns(vL*1.1); }
  else if(pat == 3){ vec2 q = vW.xz*vec2(2.6, 1.); float n = h1(vec3(floor(q*vec2(1., .9) + vec2(0, .37*floor(q.x))), 1.)), n2 = h1(vec3(floor(vec2(vW.x*.7, vW.z*3.4)), 5.)), fade = smoothstep(.9, .25, length(fwidth(vW.xz)));
    alb = mix(alb, alb*(.55 + .5*n) + vec3(.05, .052, .056)*(step(.72, n)*.9 + step(.8, n2)*.7), fade*.9 + .1); ao = .75; }
  else if(pat == 4){ float g = seam(vU.x + 5., 42., .5); alb *= 1. - .3*g; alb = mix(alb, alb*vec3(.66, .67, .69), smoothstep(23.2, 22.6, vW.y)); alb *= 1. - .35*(1. - smoothstep(0., .35, abs(vW.y - 22.9)));
    em += alb*wash(k); ao = mix(.55, 1., smoothstep(0., 40., vW.y)); }
  else if(pat == 5){ float g = seam(vU.x, 42., .42); alb *= 1. - .45*g; float u = mod(vU.x, 42.) - 21.;
    alb *= 1. - .6*(1. - smoothstep(1.7, 2., abs(u)))*(1. - smoothstep(.55, .75, abs(vW.y - 68.6*k))); ao = .95; }
  else if(pat == 6){ float x = abs(vW.x)/W; em += alb*uCove*(.42 + 1.1*smoothstep(.16, .47, x)); em *= 1. - .22*seam(vU.x, 63., .4); }
  else if(pat == 7){ // the pane: a shade part way down, or the sky with the wing in it
    if(vU.y > 1. - vS*2. - .02 && vS > 0.){ alb = vec3(.8, .8, .79); rough = .7; em = alb*(uNight > .5 ? .03 : .42); }
    else { vec3 d = -V; em = sky(d); float ax = abs(vW.x), dx = abs(d.x), t = (-34. - vW.y + .09*(ax - W))/(d.y - .09*dx), day = uNight > 1.5 ? .009 : uNight > .5 ? .13 : 1.;
      if(d.y - .09*dx < 0. && t > 0.){ float s = ax + dx*t - W, z = vW.z + d.z*t, le = uBody.w - 95. + s*.46, te = uBody.w + 80. + max(0., s - 210.)*.24;
        if(s > 0. && s < 600. && z > le && z < te){ float c = (z - le)/(te - le); em = vec3(.72, .75, .79)*(1.25 - .35*c)*day; if(c < .1) em = vec3(1.05)*day; em *= 1. - .4*(1. - smoothstep(.004, .012, abs(c - .68))); } }
      float tw = (W + 600. - ax)/max(dx, .001), y = vW.y + d.y*tw, z = vW.z + d.z*tw, v = (y - 20.)/95.;
      if(v > 0. && v < 1. && z > uBody.w + 184. + v*46. && z < uBody.w + 262. + v*12.) em = uWinglet*1.5*day; alb = vec3(0); } }
  else if(pat == 8){ vec4 t = texture(uTex, vU); em = pow(t.rgb, vec3(2.2))*uGlow; alb = vec3(.01); }
  else if(pat == 9){ em = uCove*3.4; alb = vec3(.8); }
  else if(pat == 16){ em = uWash*2.6*(1. - .5*seam(vW.z, 42., .5)); }
  else if(pat == 10){ float g = fbm(vec3(vL.x*2.2, vL.y*2.2, vL.z*.16)*1.6); alb *= .62 + .75*g; }
  else if(pat == 11){ ao = 1.; }
  else if(pat == 13){ vec2 q = vK > 0 ? vU : vL.xy; vec2 c = q*9.; float n = h1(vec3(floor(c), 3.)), t = step(.5, fract((floor(c.x) + floor(c.y))*.25)); float fade = smoothstep(.3, .08, length(fwidth(q)));
    alb *= mix(1., .55 + .55*n + .35*t, fade); N = normalize(N + .22*fade*(vec3(h1(vec3(floor(c), 9.)), h1(vec3(floor(c), 5.)), 0.) - .5)); }
  else if(pat == 14){ alb *= .8 + .3*step(.5, fract(vL.x*4. + vL.z*4.)); }
  else if(pat == 15){ float v = fbm(vec3(vL.x*.5 + 4.*ns(vL*.22), vL.y*.5, vL.z*.22)*1.3); v = abs(v - .5); alb *= 1. - .26*smoothstep(.05, .0, v) - .06*ns(vL*.6); }
  else if(pat == 12){ vec4 t = texture(uTex, vU); if(t.a < .4) discard; alb = pow(t.rgb/max(t.a, .01), vec3(2.2)); }

  vec3 L = uL; float nl = dot(N, L), sh = 1.; vec3 lc = uLc;
  if(uKind == 1){ float side = sign(L.x), a = clamp((vW.x*side/W + 1.)*.5, 0., 1.); lc *= mix(.12, 1., a*a); }
  if(uKind == 2){ // the sun gets in only where a window is
    float t = (W*sign(L.x) - vW.x)/L.x; vec3 q = vW + L*t; vec2 w = vec2(mod(q.z, ${CV_WIN.toFixed(1)}) - ${(CV_WIN/2).toFixed(1)}, q.y - ${CV_WINY.toFixed(1)})/vec2(4.6, 6.5);
    w *= w; w *= w; lc *= 1. - smoothstep(.8, 1.2, w.x + w.y); if(q.z < 0. || q.z > uBody.z) lc = vec3(0); }
  vec3 c = alb*mix(uDn, uUp, N.y*.5 + .5)*ao + em;
  float nv = max(dot(N, V), .02); vec3 R = reflect(-V, N), env = mix(uDn, uUp*1.6, smoothstep(-.2, .7, R.y));
  float fr = f0 + (1. - f0)*pow(1. - nv, 5.)*(1. - rough*.8); vec3 tint = f0 > .3 ? alb : vec3(1);
  c += env*fr*tint*ao*(1. - rough*.7);
  if(nl > 0. && max(lc.r, lc.b) > 0.){
    vec4 p = uSM*vec4(vW + N*.55, 1.); vec3 s = p.xyz*.5 + .5;
    if(all(greaterThan(s, vec3(0))) && all(lessThan(s, vec3(1)))) sh = texture(uSh, vec3(s.xy, s.z - .0016));
    vec3 Hv = normalize(L + V); float nh = max(dot(N, Hv), 0.), vh = max(dot(V, Hv), 0.), a = rough*rough, a2 = a*a, dn = nh*nh*(a2 - 1.) + 1.;
    float D = a2/(3.14159*dn*dn), G = .25/mix(nl*nv*4. + .001, 1., a), F = f0 + (1. - f0)*pow(1. - vh, 5.);
    c += sh*lc*nl*(alb + min(D*G*F, 6.)*tint);
  }
  o = vec4(min(c, vec3(40.)), 1.); }`;
const CV_QUAD_VS = `#version 300 es
out vec2 u; void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); u = p*.5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const CV_COPY_FS = `#version 300 es
precision highp float; in vec2 u; out vec4 o; uniform sampler2D uT; void main(){ o = texture(uT, u); }`;
const CV_SHOW_FS = `#version 300 es
precision highp float; in vec2 u; out vec4 o; uniform sampler2D uT; uniform float uN, uEx, uVig, uBloom;
vec3 film(vec3 x){ return clamp((x*(2.51*x + .03))/(x*(2.43*x + .59) + .14), 0., 1.); }
void main(){ vec3 c = texture(uT, u).rgb/uN, b = vec3(0);
  b += textureLod(uT, u, 3.).rgb*.4 + textureLod(uT, u, 4.5).rgb*.35 + textureLod(uT, u, 6.).rgb*.25;
  c = mix(c, b/uN, uBloom); vec2 q = u - .5; c *= uEx*(1. - uVig*dot(q, q));
  c = film(c); c = mix(vec3(dot(c, vec3(.3, .59, .11))), c, .86); c = pow(c, vec3(1./2.2)); o = vec4(c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)))*43758.5453) - .5)/255., 1.); }`;

let CV = null;                                          // the one drawing context, made when first needed
function cvReady(){
  if(CV) return CV.ok;
  const canvas = document.createElement("canvas"), ask = {antialias:false, alpha:false, powerPreference:"high-performance"};
  // Without a graphics card some browsers draw in software. That works, slowly.
  const quick = canvas.getContext("webgl2", Object.assign({failIfMajorPerformanceCaveat:true}, ask)), gl = quick || canvas.getContext("webgl2", ask);
  const info = gl && gl.getExtension("WEBGL_debug_renderer_info"), by = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : "";
  CV = {ok:false, canvas, gl, soft: !quick || /swiftshader|llvmpipe|software|basic render/i.test(by), meshes:new Map()};
  if(!gl || !(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"))) return false;
  const prog = (v, f) => { const p = gl.createProgram();
    for(const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]){ const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x);
      if(!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) console.warn("cabin view:", gl.getShaderInfoLog(x)); }
    gl.linkProgram(p); if(!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    const u = {}; for(let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++){ const a = gl.getActiveUniform(p, i).name.replace("[0]", ""); u[a] = gl.getUniformLocation(p, a); }
    return {p, u}; };
  CV.main = prog(CV_VS, CV_FS); CV.cast = prog(CV_VS, CV_SHADOW_FS); CV.copy = prog(CV_QUAD_VS, CV_COPY_FS); CV.show = prog(CV_QUAD_VS, CV_SHOW_FS);
  if(!CV.main || !CV.cast || !CV.copy || !CV.show) return false;
  const tex = (f, w, h, a, b, t, near) => { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texImage2D(gl.TEXTURE_2D, 0, f, w, h, 0, a, b, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, near ? gl.NEAREST : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, near ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return x; };
  CV.tex = tex; CV.blank = gl.createVertexArray();
  CV.sw = 2048; CV.sh = 1024;
  CV.depth = tex(gl.DEPTH_COMPONENT24, CV.sw, CV.sh, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  CV.castTo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, CV.castTo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, CV.depth, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  { // the table of noise: green is red again, as it will be one step further on
    const a = new Uint8Array(65536), b = new Uint8Array(131072); let r = 1234567;
    for(let i = 0; i < 65536; i++){ r = (Math.imul(r, 1664525) + 1013904223) >>> 0; a[i] = r >>> 24; }
    for(let i = 0; i < 65536; i++){ b[i*2] = a[i]; b[i*2+1] = a[((i & 255) + 37 & 255) + ((i >> 8) + 239 & 255)*256]; }
    CV.ns = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, CV.ns); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 256, 256, 0, gl.RG, gl.UNSIGNED_BYTE, b); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); }
  CV.sheet = document.createElement("canvas"); CV.sheet.width = 1024; CV.sheet.height = 512; CV.pic = gl.createTexture();
  // A lost context takes everything with it. Forget it all and start again.
  canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); CV = null; if(typeof cvLost === "function") cvLost(); });
  CV.ok = true; return true;
}
/* A view: a size, a scene, a camera and a light, and the sum of its passes. */
function cvView(w, h){
  const gl = CV.gl, V = {w, h, n: 0};
  V.one = CV.tex(gl.RGBA16F, w, h, gl.RGBA, gl.HALF_FLOAT, null, true); V.sum = CV.tex(gl.RGBA16F, w, h, gl.RGBA, gl.HALF_FLOAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  V.z = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, V.z); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
  for(const k of ["one", "sum"]){ const f = V[k+"To"] = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, V[k], 0);
    if(k === "one") gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, V.z); }
  return V;
}
function cvDrop(V){
  if(!V) return; const gl = CV.gl; gl.deleteTexture(V.one); gl.deleteTexture(V.sum); gl.deleteFramebuffer(V.oneTo); gl.deleteFramebuffer(V.sumTo); gl.deleteRenderbuffer(V.z);
}
/* A shape, sent to the card once and kept while something uses it. */
function cvUpload(set){
  const gl = CV.gl; let m = CV.meshes.get(set.key);
  if(!m){
    const s = set.make(), v = gl.createVertexArray(); gl.bindVertexArray(v); m = {vao: v, n: s.i.length, inst: gl.createBuffer(), bufs: []};
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(s.v), gl.STATIC_DRAW);
    [[0,3,0],[1,3,12],[2,2,24],[3,1,32]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 36, o); });
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(s.i), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.inst); gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(4, 1);
    m.bufs = [vb, ib]; CV.meshes.set(set.key, m);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, m.inst); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(set.at), gl.DYNAMIC_DRAW);
  m.count = m.shade = set.at.length/4; m.cast = set.cast; return m;
}
function cvForget(views){
  const gl = CV.gl, keep = new Set(views.flatMap(V => V ? V.scene.sets.flatMap(s => [0, 1, 2, 3].map(i => s.key + "~".repeat(i))) : []));
  for(const [k, m] of CV.meshes) if(!keep.has(k)){ gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.inst); m.bufs.forEach(b => gl.deleteBuffer(b)); CV.meshes.delete(k); }
}
const cvLin = hex => lvRgb(hex).map(v => Math.pow(v/255, 2.2));
/* The colours of everything, from the livery and the seat cover. */
function cvColours(lv){
  const seat = lv.cabin || CABIN_CLOTH, mix = (a, b, t) => lvMix(a, b, t), pale = lvLum(lvRgb(seat)) > 0.25;
  const c = {fabric:seat, insert:mix(seat, pale ? "#000000" : "#FFFFFF", pale ? 0.88 : 0.87), accent:lv.color, shell:"#C4C7CA", dark:"#2B2F34", metal:"#A9AFB5", tray:"#9BA1A7",
    carpet:mix("#2A2F37", seat, 0.72), wall:"#ECEAE5", bin:"#F1F0ED", ceiling:"#F6F6F4", window:"#101418", picture:"#050607", lamp:"#FFFFFF", wood:"#7A5233",
    leather:seat, leather2:mix(seat, "#000000", 0.86), panel:"#E4E2DD", stripe:lv.color2 || lv.color, studio:"#D9DEE3", decal:"#FFFFFF",
    cushion:mix(seat, "#0B0E14", pale ? 0.7 : 0.45), trim:"#A2A5A9", piping:mix(lv.color, "#1A1D22", 0.72), strap:"#23262B", arm:"#A3A8AE", cap:"#474C53", stone:"#E9E7E3",
    tweed:mix(seat, "#4A4642", 0.45), card:"#EDEEEF", suite:"#565C64", wash:"#FFFFFF"};
  const out = new Float32Array(CV_FEEL.length*4);
  for(const k in CV_MAT) out.set([...cvLin(c[k]), CV_FEEL[CV_MAT[k]][0]], CV_MAT[k]*4);
  return out;
}
/* The sheet of small pictures: what is on the screens, the signs, the name. */
function cvPictures(o){
  const c = CV.sheet, x = c.getContext("2d"), gl = CV.gl; x.clearRect(0, 0, 1024, 512);
  const g = x.createLinearGradient(0, 0, 0, 316); g.addColorStop(0, "#0E2033"); g.addColorStop(1, "#1B3A57"); x.fillStyle = g; x.fillRect(0, 0, 512, 318);
  x.strokeStyle = "rgba(255,255,255,.07)"; x.lineWidth = 1; for(let i = 1; i < 12; i++){ x.beginPath(); x.moveTo(i*44, 0); x.lineTo(i*44, 318); x.moveTo(0, i*32); x.lineTo(512, i*32); x.stroke(); }
  x.fillStyle = o.paint; x.fillRect(0, 0, 512, 48);
  const fit = (s, px, w, face) => { do{ x.font = `700 ${px}px ${face}`; px -= 2; } while(px > 9 && x.measureText(s).width > w); };
  const disp = "'Barlow Condensed', 'Arial Narrow', sans-serif";
  x.fillStyle = o.ink; x.textBaseline = "middle"; x.textAlign = "left"; fit(o.name, 34, 470, disp); x.fillText(o.name, 20, 26);
  x.strokeStyle = "rgba(255,255,255,.35)"; x.lineWidth = 4; x.setLineDash([3, 9]); x.beginPath(); x.moveTo(70, 206); x.quadraticCurveTo(256, 74, 442, 206); x.stroke(); x.setLineDash([]);
  x.strokeStyle = o.bright; x.lineWidth = 6; x.beginPath(); x.moveTo(70, 206); x.quadraticCurveTo(156, 145, 240, 140); x.stroke();
  x.fillStyle = "#fff"; for(const p of [[70, 206], [442, 206]]){ x.beginPath(); x.arc(p[0], p[1], 9, 0, 7); x.fill(); }
  x.save(); x.translate(256, 140); x.beginPath(); x.moveTo(24, 0); x.lineTo(-14, -16); x.lineTo(-6, 0); x.lineTo(-14, 16); x.closePath(); x.fill(); x.restore();
  x.textAlign = "center"; x.font = `700 50px ${disp}`; x.fillText(o.from, 74, 256); x.fillText(o.to, 438, 256);
  x.font = `600 30px ${disp}`; x.fillStyle = "rgba(255,255,255,.75)"; x.fillText(o.line, 256, 258);
  x.fillStyle = "#0B6B3A"; x.fillRect(0, 332, 256, 100); x.fillStyle = "#fff"; x.font = "700 72px Arial, sans-serif"; x.fillText("EXIT", 128, 386);
  x.fillStyle = o.lettering; fit(o.name, 110, 480, disp); x.fillText(o.name, 768, 80);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.bindTexture(gl.TEXTURE_2D, CV.pic); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
}

/* What the light is doing. `up` and `dn` stand for light that has already
   bounced; everything with a direction is cast, and shadowed. */
const CV_LIGHT = {
  day:     {side:[1.5, 1.66, 1.85], sun:[15, 13.4, 11], up:[.2, .21, .23], dn:[.17, .17, .17], night:0},
  evening: {side:[.34, .16, .07], sun:[2.4, .95, .26], up:[.035, .026, .035], dn:[.014, .011, .014], night:1},
  night:   {side:[.02, .026, .045], sun:[0, 0, 0], up:[.012, .013, .02], dn:[.006, .006, .009], night:2},
  studio:  {ceil:[1.7, 1.68, 1.64], side:[.5, .52, .56], sun:[0, 0, 0], up:[.42, .43, .45], dn:[.22, .22, .22], cove:[0, 0, 0], wash:[0, 0, 0], glow:.9, ex:.72, night:0}
};
/* The cabin's own lights over what comes in at the windows. `mood` is a colour
   for the strip along the ceiling, one for the strip above the windows, and how
   bright they are in per cent. The light that lands on seats is paler than the
   strip it came from, as reading lights and white walls make it, and the eye
   opens up in the dark, though not all the way. */
function cvLit(out, mood){
  const O = CV_LIGHT[out] || CV_LIGHT.day, b = mood.level/100, lum = c => c[0]*0.3 + c[1]*0.59 + c[2]*0.11;
  const strip = hex => { const c = cvLin(hex), k = 0.35 + 0.65/Math.max(0.3, Math.max(...c)); return c.map(v => v*k*b); };
  const pale = c => { const g = (c[0] + c[1] + c[2])/3; return c.map(v => v*0.74 + g*0.26); }, add = (a, c, k) => a.map((v, i) => v + c[i]*k);
  const C = strip(mood.ceil), W = strip(mood.wall), c = pale(C), w = pale(W);
  const ceil = c.map(v => v*0.92), side = add(O.side, w, 0.5), seen = lum(ceil) + 0.35*lum(side);
  return {ceil, side, sun:O.sun, night:O.night, up:add(add(O.up, c, 0.2), w, 0.05), dn:add(add(O.dn, c, 0.14), w, 0.03), cove:C, wash:W,
    glow:1.1, ex:0.82*Math.min(3, Math.pow(1.46/Math.max(0.05, seen), 0.5))};
}
const CV_ORDER = [0, 1, 0, 2, 0, 1, 0, 0];              // ceiling, window, sun: eight passes make a fair average
const CV_QUICK = [0, 1, 0, 1, 2];                       // and five will do while you look round

/* Point the view at a scene. Nothing is drawn until cvPass(). */
function cvLook(V, scene, cam, light, colours, winglet, rough, quick){
  const list = [], span = cam.span || 230, fz = Math.cos(cam.yaw);
  for(const s of scene.sets){
    if(cam.studio){ list.push(cvUpload(s)); continue; }
    // Rows behind you are left out, except the few whose shadows you can see. Rows
    // far ahead are a few pixels high, so they get simpler copies, and so does
    // everything while you look round: it is the number of shapes that takes the
    // time, far more than the size of the picture.
    const by = [[], [], [], []], cuts = rough || quick ? [-1e9, 84, 230] : [84, 230, 370], hid = /^suite/.test(s.key) ? -64 : -32;
    for(let i = 0; i < s.at.length; i += 4){
      const a = s.at.slice(i, i+4), ahead = (a[2] - cam.eye[2])*(fz < 0 ? -1 : 1);
      if(!s.many || (Math.abs(fz) > 0.45 ? ahead > -70 : Math.abs(ahead) < 460)) by[!s.many ? 0 : ahead < hid ? 2 : cuts.filter(d => ahead > d).length].push([ahead, a]);
    }
    for(const [set, key, lod] of by.map((set, i) => [set, s.key + "~".repeat(i), i])) if(set.length){
      set.sort((x, y) => x[0] - y[0]);
      const m = cvUpload({key, cast: s.cast, at: set.flatMap(x => x[1]), make: () => { cvLod = lod; try{ return s.make(); } finally { cvLod = 0; } }});
      m.shade = s.many ? set.filter(x => x[0] < span*1.72 + 50).length : m.count; list.push(m);
    }
  }
  Object.assign(V, {scene, cam, light: light === "studio" ? CV_LIGHT.studio : light, colours, winglet, n: 0, list, order: quick ? CV_QUICK : CV_ORDER});
}
const cvDot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2], cvCross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const cvUnit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };
function cvDraw(V, all){
  const gl = CV.gl; for(const m of V.list){ const k = all ? m.count : m.cast ? m.shade : 0;
    if(k){ gl.bindVertexArray(m.vao); gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0, k); } }
}
/* Light the scene from one more direction and add it to the sum. */
function cvPass(V){
  const gl = CV.gl, i = V.n, c = V.cam, Q = V.light, S = V.scene, B = S.B;
  const r = (k) => (0.5 + (i + 1)*[0.7548776662, 0.5698402910, 0.8191725134, 0.6710436067, 0.5497004779][k]) % 1;     // even, never repeating
  const O = V.order, kind = O[i % O.length], due = O.length/O.filter(k => k === kind).length; let d, lc;
  if(kind === 0){ d = cvUnit([(r(0)*2-1)*0.95, 1, (r(1)*2-1)*0.9]); lc = Q.ceil.map(v => v*due); }
  else if(kind === 1){ d = cvUnit([(i % 8 === 1) === (i % 16 < 8) ? 1 : -1, 0.1 + r(0)*0.6, (r(1)*2-1)*0.9]); lc = Q.side.map(v => v*due); }
  else { d = cvUnit([-1 + (r(0)-0.5)*0.02, (Q.night ? 0.1 : 0.27) + (r(1)-0.5)*0.02, -0.5]); lc = Q.sun.map(v => v*due); }

  // the shadows this direction casts, over the length of cabin in view
  const w = d, u = cvUnit([-w[2]*w[0], -w[2]*w[1], 1 - w[2]*w[2]]), v = cvCross(w, u), R = c.span || 230, C = [0, 38, c.eye[2] + Math.cos(c.yaw)*(c.studio ? 0 : R*0.72)], Rv = B.W + 42, Rd = 320;
  const row = (a, s) => [a[0]/s, a[1]/s, a[2]/s, -cvDot(a, C)/s], X = row(u, R), Y = row(v, Rv), Z = row(w.map(k => -k), Rd);
  const SM = new Float32Array([X[0],Y[0],Z[0],0, X[1],Y[1],Z[1],0, X[2],Y[2],Z[2],0, X[3],Y[3],Z[3],1]);
  gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, CV.castTo); gl.viewport(0, 0, CV.sw, CV.sh); gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.useProgram(CV.cast.p); gl.uniformMatrix4fv(CV.cast.u.uVP, false, SM); cvDraw(V, false);

  // the camera, moved a hair each pass: that is the smooth edges, and a lens
  const f = [Math.sin(c.yaw)*Math.cos(c.tilt), Math.sin(c.tilt), Math.cos(c.yaw)*Math.cos(c.tilt)], rt = cvUnit(cvCross(f, [0, 1, 0])), up = cvCross(rt, f);
  const lens = c.lens === undefined ? 0.07 : c.lens, a0 = r(2)*Math.PI*2, a1 = Math.sqrt(r(3))*lens, far = c.focus || 95, sx = Math.cos(a0)*a1, sy = Math.sin(a0)*a1;
  const eye = c.eye.map((k, j) => k + rt[j]*sx + up[j]*sy), n = 1.5, z1 = 2200, th = Math.tan(c.fov*Math.PI/360), asp = V.w/V.h;
  const jx = (r(4)*2-1)/V.w + sx/(far*th*asp), jy = (((r(0)*7.3) % 1)*2-1)/V.h + sy/(far*th);
  const px = 1/(th*asp), py = 1/th, za = (z1+n)/(n-z1), zb = 2*z1*n/(n-z1), e = [-cvDot(rt, eye), -cvDot(up, eye), cvDot(f, eye)];
  // projection times view, with the shift in the third column of the projection
  const col = (k) => { const X = k < 3 ? rt[k] : e[0], Y = k < 3 ? up[k] : e[1], Z = k < 3 ? -f[k] : e[2], W = -Z;
    return [px*X + jx*W, py*Y + jy*W, za*Z + (k === 3 ? zb : 0), W]; };
  const VP = new Float32Array([...col(0), ...col(1), ...col(2), ...col(3)]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, V.oneTo); gl.viewport(0, 0, V.w, V.h); const bg = c.studio ? cvLin("#EEF1F4").map(k => k*2.2) : [0, 0, 0];
  gl.clearColor(bg[0], bg[1], bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const U = CV.main.u; gl.useProgram(CV.main.p);
  gl.uniformMatrix4fv(U.uVP, false, VP); gl.uniformMatrix4fv(U.uSM, false, SM); gl.uniform3fv(U.uEye, eye); gl.uniform3fv(U.uL, d); gl.uniform3fv(U.uLc, lc);
  gl.uniform3fv(U.uUp, Q.up); gl.uniform3fv(U.uDn, Q.dn); gl.uniform3fv(U.uCove, Q.cove); gl.uniform3fv(U.uWash, Q.wash); gl.uniform3fv(U.uWinglet, cvLin(V.winglet || "#C56A12"));
  gl.uniform1i(U.uKind, kind); gl.uniform1f(U.uNight, Q.night); gl.uniform1f(U.uGlow, Q.glow); gl.uniform4f(U.uBody, B.W, B.H, S.len, S.wing || 0);
  gl.uniform4fv(U.uCol, V.colours); gl.uniform4fv(U.uFeel, CV.feel = CV.feel || new Float32Array(CV_FEEL.flatMap(k => [...k, 0])));
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, CV.depth); gl.uniform1i(U.uSh, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, CV.pic); gl.uniform1i(U.uTex, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, CV.ns); gl.uniform1i(U.uNs, 2); gl.activeTexture(gl.TEXTURE0);
  cvDraw(V, true);

  gl.bindFramebuffer(gl.FRAMEBUFFER, V.sumTo); gl.disable(gl.DEPTH_TEST); if(!i){ gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(CV.copy.p); gl.bindVertexArray(CV.blank);
  gl.bindTexture(gl.TEXTURE_2D, V.one); gl.uniform1i(CV.copy.u.uT, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND);
  V.n++;
}
/* Put the average so far on the canvas, or hand it back as a small picture. */
function cvShow(V, small){
  const gl = CV.gl, u = CV.show.u; let to = null, tx = null;
  if(small){ tx = CV.tex(gl.RGBA8, V.w, V.h, gl.RGBA, gl.UNSIGNED_BYTE); to = gl.createFramebuffer(); }
  else if(CV.canvas.width !== V.w || CV.canvas.height !== V.h){ CV.canvas.width = V.w; CV.canvas.height = V.h; }
  gl.bindFramebuffer(gl.FRAMEBUFFER, to); if(small) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0);
  gl.viewport(0, 0, V.w, V.h); gl.disable(gl.DEPTH_TEST);
  gl.useProgram(CV.show.p); gl.bindVertexArray(CV.blank); gl.bindTexture(gl.TEXTURE_2D, V.sum); gl.generateMipmap(gl.TEXTURE_2D);
  gl.uniform1i(u.uT, 0); gl.uniform1f(u.uN, Math.max(1, V.n)); gl.uniform1f(u.uEx, V.light.ex); gl.uniform1f(u.uVig, V.cam.studio ? 0 : 0.55); gl.uniform1f(u.uBloom, V.cam.studio ? 0 : V.light.night ? 0.13 : 0.1);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if(!small) return null;
  const px = new Uint8Array(V.w*V.h*4), c = document.createElement("canvas"); gl.readPixels(0, 0, V.w, V.h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(to); gl.deleteTexture(tx);
  c.width = V.w; c.height = V.h; const x = c.getContext("2d"), im = x.createImageData(V.w, V.h);
  for(let y = 0; y < V.h; y++) im.data.set(px.subarray((V.h-1-y)*V.w*4, (V.h-y)*V.w*4), y*V.w*4);       // it reads from the bottom up
  x.putImageData(im, 0, 0); return c.toDataURL("image/jpeg", 0.9);
}
/* Where to put the camera: in the aisle at one end of a cabin, or in a seat. */
function cvStand(scene, at){
  const s = at.seat && scene.seats.find(x => x.id === at.seat), clamp = v => Math.max(5, Math.min(scene.len - 5, v));
  if(s) return {eye: s.eye, yaw: s.yaw + (at.yaw || 0), tilt: -0.1 + (at.tilt || 0), fov: 64, focus: 34, lens: 0.05};
  const c = scene.seen[at.cabin] || Object.values(scene.seen)[0] || {a: 0, z: scene.len, mid: 0};
  // step back into whatever open floor there is before the next wall or cabin
  const free = v => v.filter(k => Math.abs(k) < 1e6), solid = [[-1e9, 0], ...scene.solid, [scene.len, 1e9]];
  const before = Math.max(...free(solid.filter(k => k[1] <= c.a + 3).map(k => k[1])), 0), after = Math.min(...free(solid.filter(k => k[0] >= c.z - 3).map(k => k[0])), scene.len);
  const z = at.fwd ? Math.max(c.z - 1, Math.min(after - 4, c.z + 18)) : Math.min(c.a + 2, Math.max(before + 3, c.a - 26));
  return {eye: [c.mid, 59, clamp(z)], yaw: (at.fwd ? Math.PI : 0) + (at.yaw || 0), tilt: -0.17 + (at.tilt || 0), fov: 50 + (at.fwd ? 0 : 5*(1 - cvSmooth(0, 14, c.a - z)))};
}
/* One seat design on its own, for the choice of seats. */
function cvStudio(style, slim, screen){
  const suite = style.kind === "lieflat", n = suite ? 1 : 2, band = 58;
  const sets = [{key:`studio${style.id}${+slim}${+screen}`, make: suite ? () => cvSuite(band, 44, style.id === "door", screen) : () => cvGroup(style, n, slim, screen), at: suite ? [-band/2, 0, -10, 1] : [0, 0, 6, 1], cast: true},
    {key:"floor", make: () => { const M = cvMesh(); cvQuad(M, [[-900, 0, -900], [900, 0, -900], [900, 0, 900], [-900, 0, 900]], CV_MAT.studio, [0, 0, 1, 1]); return M; }, at:[0, 0, 0, 1], cast: false}];
  // a suite is seen from across the aisle, where the way in and the footrest show
  const from = suite ? [-115, 144, -16] : [-62, 60, -98], to = suite ? [-1, 23, 18] : [0, 25, -2], d = [0, 1, 2].map(k => to[k] - from[k]), l = Math.hypot(...d);
  return {scene: {sets, B: {W: 90, H: 86}, len: 400, wing: 0}, cam: {eye: from, yaw: Math.atan2(d[0], d[2]), tilt: Math.asin(d[1]/l), fov: suite ? 35 : style.kind === "recliner" ? 35 : 31, focus: l, lens: 0, studio: true, span: 110}};
}
