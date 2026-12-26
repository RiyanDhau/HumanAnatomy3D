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
// Positive inside the garment. Zero is the hem.
export function briefs(p, female) {
  const ax = Math.abs(p.x), top = female ? .965 : .995;
  const low = female ? .735 + Math.max(0, ax - .022) * (p.z > 0 ? 1.25 : .7) : .73 + Math.max(0, ax - .05) * .7;
  return Math.min(top - p.y, p.y - low, .187 - ax);
}
export function bra(p) {
  const ax = Math.abs(p.x), top = p.z > 0 ? 1.278 + Math.min(ax, .08) * .45 : 1.235;
  return Math.max(Math.min(p.y - 1.175, top - p.y, .165 - ax), Math.min(.009 - Math.abs(ax - .082), p.y - 1.21, 1.52 - p.y));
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
// Cuts one welded skin surface into skin, hem and fabric. No skin is left under the fabric.
export function dress(pos, index, female) {
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos.flatMap(p => shapeBody(p.clone(), female, true).toArray()), 3));
  g.setIndex(index); g = mergeVertices(g, 1e-5); g.computeVertexNormals();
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
  for (let i = 0; i < ix.count; i += 3) {
    const t = [verts[ix.getX(i)], verts[ix.getX(i+1)], verts[ix.getX(i+2)]];
    emit('skin', clip(t, 0, false));
    const inside = clip(t, 0, true);
    for (let k = 1; k + 1 < inside.length; k++) { const s = [inside[0], inside[k], inside[k+1]]; emit('hem', clip(s, HEM, false)); emit('cloth', clip(s, HEM, true)); }
  }
  return Object.fromEntries(Object.entries(out).map(([k, [p, n]]) => [k, new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(n, 3))]));
}