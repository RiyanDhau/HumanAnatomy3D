import * as THREE from 'three';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
const V3 = THREE.Vector3, clamp = THREE.MathUtils.clamp;
const curve = (pts, y) => { if (y <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (y <= pts[i][0]) { const [a,b] = pts[i-1], [c,d] = pts[i]; return b + (d-b) * THREE.MathUtils.smoothstep(y, a, c); } return pts.at(-1)[1]; };
// Units: metres, floor at y = 0, +z is the front of a 1.75 m body.
const WIDTH = [[.45,1],[.78,1.04],[.90,1.08],[.99,1.01],[1.09,.87],[1.20,.91],[1.30,.93],[1.42,.89],[1.54,.93],[1.75,.96]];   // female / male width
export function shapeBody(p, female, skin) {
  const ax = Math.abs(p.x);
  if (skin && ax < .07 && p.y > .66 && p.y < .93) {   // smooth the genital area under the briefs
    const lim = curve([[.66,.04],[.73,.025],[.80,female ? .045 : .065],[.86,female ? .085 : .095],[.93,.12]], p.y) + .06 * (ax/.07)**4;
    p.z = Math.min(p.z, lim);
  }
  if (!female) return p;
  if (skin && p.z > .03 && ax < .16) {   // breasts are part of the skin surface itself
    const dy = p.y - 1.25;
    p.z += .042 * Math.exp(-(((ax - .078)/.05)**2) - (dy / (dy > 0 ? .065 : .038))**2) * THREE.MathUtils.smoothstep(p.z, .03, .08);
  }
  p.x += Math.sign(p.x) * Math.min(ax, .17) * (curve(WIDTH, p.y) - 1);   // arms shift with the torso, keeping their thickness
  return p;
}
// Positive inside the garment, zero at the edge. Scaling a term down widens that edge's elastic band.
export function briefs(p, female) {
  const ax = Math.abs(p.x), w = THREE.MathUtils.smoothstep(p.z, -.05, .05);   // 0 back, 1 front, blended at the hips
  const top = (female ? .965 : .995) - w * .014 * Math.max(0, 1 - (ax/.17)**2);   // waist dips at the front
  const t = Math.max(0, ax - .02) / .17;
  const low = female ? .735 + THREE.MathUtils.lerp(.12 * t**1.15, .17 * t**1.35, w) : .715 + .012 * Math.min(1, ax/.1);   // male: trunks
  const gusset = (female ? .02 : 0) * Math.max(0, 1 - (ax/.04)**2);   // fabric continues under the crotch
  return Math.min((top - p.y) * .4, p.y - low + gusset, .215 - ax);
}
export function bra(p) {
  const ax = Math.abs(p.x), top = p.z > 0 ? 1.258 + .05 * Math.exp(-(((ax - .083)/.042)**2)) : 1.232;
  const band = Math.min((p.y - 1.172) * .5, top - p.y, .158 - ax);
  return Math.max(band, Math.min(.008 - Math.abs(ax - .083), p.y - 1.22, 1.52 - p.y));
}
// Relaxes the surface where fabric sits, so anatomy under it does not print through.
function relax(g, female) {
  const P = g.attributes.position, ix = g.index.array, near = [...Array(P.count)].map(() => new Set());
  for (let i = 0; i < ix.length; i += 3) for (let k = 0; k < 3; k++) { const a = ix[i+k], b = ix[i+(k+1)%3]; near[a].add(b); near[b].add(a); }
  const p = new V3(), sum = new V3(), crotch = [], chest = [];
  for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i);
    if (Math.abs(p.x) < .085 && p.y > .68 && p.y < .93 && p.z > -.02) crotch.push(i);
    else if (female && bra(p) > 0) chest.push(i); }
  for (const [list, rounds] of [[crotch, 220], [chest, 14]]) for (let r = 0; r < rounds; r++) {
    const next = list.map(i => { sum.set(0,0,0); for (const j of near[i]) sum.add(p.fromBufferAttribute(P, j));
      return p.fromBufferAttribute(P, i).clone().lerp(sum.divideScalar(near[i].size), .6); });
    list.forEach((i, k) => P.setXYZ(i, next[k].x, next[k].y, next[k].z));
  }
}
function clip(tri, level, above) {
  const out = [];
  tri.forEach((a, i) => {
    const b = tri[(i+1) % tri.length], da = (a.f - level) * (above ? 1 : -1), db = (b.f - level) * (above ? 1 : -1);
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) { const t = da / (da - db); out.push({p:a.p.clone().lerp(b.p, t), n:a.n.clone().lerp(b.n, t).normalize(), f:level}); }
  });
  return out;
}
// Briefs are their own smooth shell, stretched over each height slice like real fabric,
// so nothing underneath (folds, gaps, holes in the model) can show.
const N_A = 120;
function hull(pts) {
  pts.sort((a,b) => a[0]-b[0] || a[1]-b[1]);
  const turn = (o,a,b) => (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0]);
  const half = list => { const h = []; for (const q of list) { while (h.length > 1 && turn(h.at(-2), h.at(-1), q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  return half(pts).concat(half([...pts].reverse()));
}
function loft(points, tris, female, y0, y1, side) {
  const rows = Math.ceil((y1 - y0) / .006), R = [], C = [], Y = [];
  for (let j = 0; j <= rows; j++) {
    const y = y0 + (y1 - y0) * j / rows;
    const h = hull(points.filter(p => Math.abs(p.y - y) < .012 && Math.abs(p.x) < .19 && (!side || p.x * side > 0)).map(p => [p.x, p.z]));
    const xs = h.map(q => q[0]), zs = h.map(q => q[1]);
    const c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
    R.push([...Array(N_A)].map((_, i) => {
      const a = i / N_A * 2 * Math.PI, d = [Math.cos(a), Math.sin(a)]; let best = 0;
      h.forEach((p, k) => { const q = h[(k+1) % h.length], ex = q[0]-p[0], ez = q[1]-p[1], den = d[0]*ez - d[1]*ex; if (Math.abs(den) < 1e-12) return;
        const t = ((p[0]-c[0])*ez - (p[1]-c[1])*ex) / den, u = ((p[0]-c[0])*d[1] - (p[1]-c[1])*d[0]) / den; if (t > best && u >= -1e-6 && u <= 1+1e-6) best = t; });
      return best;
    }));
    C.push(c); Y.push(y);
  }
  const blur = (get, n, wrap) => [...Array(n)].map((_, i) => { let s = 0, w = 0; for (let k = -7; k <= 7; k++) { let q = i + k; q = wrap ? (q + n) % n : Math.min(n-1, Math.max(0, q)); const g = Math.exp(-k*k/18); s += g * get(q); w += g; } return s / w; });
  let r = R.map(row => blur(i => row[i], N_A, true));
  const cols = [...Array(N_A)].map((_, i) => blur(j => r[j][i], rows+1));
  // true outline of the body at each height, so the edges of the garment can hug it
  const tight = Y.map((y, j) => { const segs = [];
    for (const tri of tris) { const cut = [];
      for (let k = 0; k < 3; k++) { const p = tri[k], q = tri[(k+1)%3]; if ((p.y > y) !== (q.y > y)) { const t = (y - p.y) / (q.y - p.y); cut.push([p.x + (q.x-p.x)*t, p.z + (q.z-p.z)*t]); } }
      if (cut.length === 2 && cut.every(p => Math.abs(p[0]) < .2 && (!side || p[0] * side > -.005))) segs.push(cut); }
    return [...Array(N_A)].map((_, i) => { const a = i / N_A * 2 * Math.PI, dx = Math.cos(a), dz = Math.sin(a), c = C[j]; let best = 0;
      for (const [p, q] of segs) { const ex = q[0]-p[0], ez = q[1]-p[1], den = dx*ez - dz*ex; if (Math.abs(den) < 1e-12) continue;
        const t = ((p[0]-c[0])*ez - (p[1]-c[1])*ex) / den, u = ((p[0]-c[0])*dz - (p[1]-c[1])*dx) / den; if (t > best && u >= 0 && u <= 1) best = t; }
      return best; }); });
  const pos = [], ix = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i < N_A; i++) { const a = i / N_A * 2 * Math.PI, x = C[j][0] + cols[i][j]*Math.cos(a), z = C[j][1] + cols[i][j]*Math.sin(a);
    // taut over the centre front and back; close to the skin towards the hips and leg openings
    const real = tight[j][i] || cols[i][j], edge = THREE.MathUtils.smoothstep(briefs(new V3(x, Y[j], z), female), .008, .045);
    const flat = Math.max(edge, 1 - THREE.MathUtils.smoothstep(Math.abs(x), .08, .125));
    const d = Math.max(real, real + (cols[i][j] - real) * flat) + .0035; pos.push(C[j][0] + d*Math.cos(a), Y[j], C[j][1] + d*Math.sin(a)); }
  for (let j = 0; j < rows; j++) for (let i = 0; i < N_A; i++) { const a = j*N_A+i, b = j*N_A+(i+1)%N_A; ix.push(a, a+N_A, b, b, a+N_A, b+N_A); }
  if (!side) { const c = pos.length / 3; pos.push(C[0][0], y0 - .008, C[0][1]); for (let i = 0; i < N_A; i++) ix.push(c, i, (i+1)%N_A); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
// Cuts one welded skin surface into skin, hem and fabric. No skin is left under the fabric.
export function dress(pos, index, female) {
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos.flatMap(p => shapeBody(p.clone(), female, true).toArray()), 3));
  g.setIndex(index); g = mergeVertices(g, 1e-5); relax(g, female); g.computeVertexNormals();
  const P = g.attributes.position, N = g.attributes.normal, ix = g.index, HEM = .006;
  const verts = [...Array(P.count)].map((_, i) => {
    const p = new V3().fromBufferAttribute(P, i), f = female ? Math.max(briefs(p, true), bra(p)) : briefs(p, false);
    return {p, n:new V3().fromBufferAttribute(N, i), f};
  });
  const out = {skin:[[],[]], hem:[[],[]], cloth:[[],[]]};
  const emit = (key, poly) => { for (let i = 1; i + 1 < poly.length; i++) for (const v of [poly[0], poly[i], poly[i+1]]) {
    const lift = .0025 * clamp(v.f / HEM, 0, 1);   // zero at the edge, so there is no gap at the hem
    out[key][0].push(v.p.x + v.n.x*lift, v.p.y + v.n.y*lift, v.p.z + v.n.z*lift); out[key][1].push(v.n.x, v.n.y, v.n.z);
  } };
  const split = poly => { for (let k = 1; k + 1 < poly.length; k++) { const s = [poly[0], poly[k], poly[k+1]]; emit('hem', clip(s, HEM, false)); emit('cloth', clip(s, HEM, true)); } };
  for (let i = 0; i < ix.count; i += 3) {
    const t = [verts[ix.getX(i)], verts[ix.getX(i+1)], verts[ix.getX(i+2)]];
    if (female && t.every(v => v.p.y > 1.1)) emit('skin', clip(t, 0, false)); else emit('skin', t);
    if (female && t.every(v => v.p.y > 1.1)) split(clip(t, 0, true));   // the bra stays on the skin surface
  }
  const points = [...Array(P.count)].map((_, i) => new V3().fromBufferAttribute(P, i));
  const tris = [...Array(ix.count / 3)].map((_, i) => [0,1,2].map(k => points[ix.getX(i*3+k)])).filter(t => t.some(p => p.y > .68 && p.y < 1.04));
  const shells = [loft(points, tris, female, female ? .728 : .732, 1.02, 0)];
  if (!female) shells.push(loft(points, tris, female, .70, .737, 1), loft(points, tris, female, .70, .737, -1));
  for (const shell of shells) {
    const sp = shell.attributes.position, sn = shell.attributes.normal, si = shell.index;
    for (let i = 0; i < si.count; i += 3) split(clip([0,1,2].map(k => { const j = si.getX(i+k), p = new V3().fromBufferAttribute(sp, j);
      return {p, n:new V3().fromBufferAttribute(sn, j), f:briefs(p, female)}; }), 0, true));
  }
  return Object.fromEntries(Object.entries(out).map(([k, [p, n]]) => [k, new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(n, 3))]));
}