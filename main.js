import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {INFO, LAYER_INFO, AREA} from './info.js';

const LAYERS = {skin:0xc99a7e, muscles:0xa8463d, skeleton:0xe6dac0, nerves:0xe8c64a, arteries:0xc0272d, veins:0x3a62b8, organs:0xb5706a};
const $ = id => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({antialias:true, alpha:true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment()).texture;
const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(2, 3, 3); scene.add(sun);
const camera = new THREE.PerspectiveCamera(35, innerWidth/innerHeight, .01, 50);
camera.position.set(0, .9, 3.6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, .9, 0);
controls.enableDamping = true; controls.zoomToCursor = true; controls.minDistance = .25; controls.maxDistance = 7; controls.autoRotateSpeed = 1.5;
const body = new THREE.Group(); scene.add(body);
const groups = {}, parts = [];

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
await Promise.all(Object.entries(LAYERS).map(async ([id, color]) => {
  const gltf = await loader.loadAsync(`models/${id}.glb`);
  for (const node of [...gltf.scene.children]) {
    const i = gltf.parser.associations.get(node)?.nodes;
    const name = (gltf.parser.json.nodes[i]?.name ?? node.name)
      .replace(/\.l$/i, ' (left)').replace(/\.r$/i, ' (right)').replace(/_/g, ' ').replace(/^\?+$/, 'Unnamed structure');
    node.traverse(o => {
      if (!o.isMesh) return;
      o.material = new THREE.MeshStandardMaterial({color, roughness:.55});
      o.userData = {name, layer:id, node, color};
    });
    parts.push(node);
  }
  groups[id] = gltf.scene; body.add(gltf.scene);
}));

// Stand the body on the floor, 1.75 m tall
const box = new THREE.Box3().setFromObject(groups.skin);
const s = 1.75 / (box.max.y - box.min.y), c = box.getCenter(new THREE.Vector3());
body.scale.setScalar(s);
body.position.set(-c.x*s, -box.min.y*s, -c.z*s);
body.updateMatrixWorld(true);
const mid = new THREE.Vector3(0, .9, 0);
for (const n of parts) {
  const off = new THREE.Box3().setFromObject(n).getCenter(new THREE.Vector3()).sub(mid);
  Object.assign(n.userData, {base:n.position.clone(), off:off.divideScalar(s)});
}

// ---------- female organs: simple shapes placed inside the male-based model ----------
const female = new THREE.Group(); scene.add(female);
const boxOf = re => { const b = new THREE.Box3(); parts.forEach(n => n.traverse(o => { if (o.isMesh && re.test(o.userData.name)) b.expandByObject(o); })); return b; };
function shape(name, geo, color, pos, scale = [1,1,1]) {
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({color, roughness:.5}));
  m.position.copy(pos); m.scale.set(...scale);
  m.userData = {name, layer:'organs', node:m, extra:true, color};
  female.add(m); return m;
}
const V = (x,y,z) => new THREE.Vector3(x,y,z), ball = r => new THREE.SphereGeometry(r, 32, 24);
const tube = pts => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, .006, 10);
{
  const bl = boxOf(/urinary bladder|^bladder/i);
  const p = bl.isEmpty() ? V(0, .9, 0) : bl.getCenter(V()).add(V(0, .03, -.03));
  shape('Uterus', ball(.028), 0xd9648a, p, [1,1.3,.75]);
  shape('Vagina', new THREE.CylinderGeometry(.012,.012,.07,20), 0xc45579, p.clone().add(V(0,-.065,.005)));
  for (const [s, side] of [[1,'left'],[-1,'right']]) {
    shape(`Fallopian tube (${side})`, tube([V(s*.022,.022,0), V(s*.05,.035,0), V(s*.07,.012,0)].map(v => v.add(p))), 0xe58aa8, V(0,0,0));
    shape(`Ovary (${side})`, ball(.014), 0xf0c6a0, p.clone().add(V(s*.065,0,0)), [1.3,1,1]);
  }
  const chest = boxOf(/pectoralis major/i);
  if (!chest.isEmpty()) for (const [s, side] of [[1,'left'],[-1,'right']]) {
    const b = shape(`Breast (${side})`, ball(.055), 0xd8a58c, V(s*.085, chest.min.y + .06, chest.max.z - .012), [1,.95,.7]);
    b.userData.breast = true;
  }
}

// ---------- female skin: the skin mesh is male, so cut out the genital region and cover the gap ----------
const skinMeshes = [];
groups.skin.traverse(o => { if (o.isMesh) skinMeshes.push(o); });
groups.skin.updateWorldMatrix(true, true);
for (const m of skinMeshes) {
  const p = m.geometry.attributes.position, ix = m.geometry.index, v = V(), cut = new Uint8Array(p.count);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).sub(body.position);
    cut[i] = Math.abs(v.x) < 0.05 && v.y > 0.665 && v.y < 0.83 && v.z > .05;
  }
  const keep = [];
  for (let i = 0; i < ix.count; i += 3) {
    const a = ix.getX(i), b = ix.getX(i+1), c = ix.getX(i+2);
    if (!(cut[a] || cut[b] || cut[c])) keep.push(a, b, c);
  }
  m.userData.maleIndex = ix;
  m.userData.femaleIndex = new THREE.BufferAttribute(new (p.count > 65535 ? Uint32Array : Uint16Array)(keep), 1);
}
{
  const PROFILE = [[.62,.03],[.68,.05],[.72,.062],[.76,.076],[.80,.086],[.84,.093]];   // y, z of the body contour
  const zAt = y => { for (let i = 1; i < PROFILE.length; i++) if (y <= PROFILE[i][0]) { const [y0,z0] = PROFILE[i-1], [y1,z1] = PROFILE[i]; return z0 + (z1 - z0) * (y - y0) / (y1 - y0); } return PROFILE.at(-1)[1]; };
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t*t*(3 - 2*t); };
  const g = new THREE.PlaneGeometry(.2, .24, 24, 32), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = .74 + P.getY(i), edge = Math.hypot(x/.1, (y - .74)/.12);
    P.setXYZ(i, x, y, zAt(y) - .012 * (x/.1)**2 - .04 * smooth(.7, 1, edge));   // edges sink below the skin so no seam shows
  }
  g.computeVertexNormals();
  const patch = new THREE.Mesh(g, new THREE.MeshStandardMaterial({color:LAYERS.skin, roughness:.55}));
  patch.position.copy(body.position);
  patch.userData = {name:'Skin', layer:'skin', extra:true, cover:true, color:LAYERS.skin};
  female.add(patch);
}

// ---------- visibility ----------
const MALE = /testi|penis|prostat|epididym|deferen|seminal|scrot|spermatic|cavernos|spongios|glans|cremaster|ejaculat|^urethra/i;
const meshes = [];
[body, female].forEach(g => g.traverse(o => { if (o.isMesh) meshes.push(o); }));
female.children.forEach(m => m.userData.base = m.position.clone());
let sex = 'male', selected = null, isolated = false;
function apply() {
  for (const o of meshes) {
    const u = o.userData;
    let v = !(sex === 'female' && MALE.test(u.name));
    if (u.extra) v = sex === 'female' && (u.cover ? groups.skin.visible : u.breast ? groups.skin.visible || groups.muscles.visible : groups.organs.visible || !groups.skin.visible);
    o.visible = v && (!isolated || o === selected);
  }
  for (const m of skinMeshes) m.geometry.setIndex(sex === 'female' ? m.userData.femaleIndex : m.userData.maleIndex);
  $('iso').setAttribute('aria-pressed', isolated);
}
const shown = o => o.visible && (o.userData.extra || groups[o.userData.layer].visible);

// ---------- toolbar ----------
for (const id in LAYERS) {
  groups[id].visible = id === 'muscles' || id === 'skeleton';
  const l = document.createElement('label');
  l.innerHTML = `<input type="checkbox" data-id="${id}"> ${id[0].toUpperCase() + id.slice(1)}<i style="background:#${LAYERS[id].toString(16)}"></i>`;
  l.firstChild.onchange = e => { groups[id].visible = e.target.checked; mark(); apply(); };
  $('layers').append(l);
}
const sync = () => $('layers').querySelectorAll('input').forEach(c => c.checked = groups[c.dataset.id].visible);
const MODES = {'Full body':['skin'], Muscles:['muscles','skeleton'], Skeleton:['skeleton'], Nerves:['nerves','skeleton'], Blood:['arteries','veins','skeleton'], Organs:['organs','skeleton']};
const mark = name => [...$('modes').children].forEach(b => b.setAttribute('aria-pressed', b.textContent === name));
function show(on) { for (const id in LAYERS) groups[id].visible = on.includes(id); isolated = false; sync(); apply(); }
for (const [name, on] of Object.entries(MODES)) {
  const b = document.createElement('button');
  b.textContent = name; b.onclick = () => { show(on); mark(name); };
  $('modes').append(b);
}

// ---------- camera glide ----------
let goal = null;
const fly = (target, pos) => goal = {target, pos};
controls.addEventListener('start', () => goal = null);
const DIR = {Front:[0,1], Back:[0,-1], Left:[1,0], Right:[-1,0]};
const far = () => innerWidth < 760 ? 5 : 3.8;
for (const b of $('views').children) b.onclick = () => {
  const [x, z] = DIR[b.textContent]; fly(V(0,.9,0), V(x*far(), .9, z*far()));
};
let expand = 0;
$('ex').oninput = e => expand = +e.target.value;
$('iso').onclick = () => { if (selected) { isolated = !isolated; apply(); } };
$('spin').onclick = e => { controls.autoRotate = !controls.autoRotate; e.target.setAttribute('aria-pressed', controls.autoRotate); };
$('all').onclick = () => { select(null); show(MODES.Muscles); mark('Muscles'); $('ex').value = expand = 0; fly(V(0,.9,0), V(0,.9,far())); };
document.querySelectorAll('[data-sex]').forEach(b => b.onclick = () => {
  sex = b.dataset.sex; select(null); apply();
  document.querySelectorAll('[data-sex]').forEach(x => x.setAttribute('aria-pressed', x === b));
  if (sex === 'female') { groups.organs.visible = true; sync(); mark(); apply(); }
});

// ---------- symptom help ----------
const SYMPTOMS = {
  Pain:'Rest the area and note when it started and what makes it worse.',
  Swelling:'Rest, raise the area if you can, and use a wrapped cold pack for a new injury.',
  Redness:'Watch whether it spreads or feels hot, which can mean infection.',
  Dryness:'Use a gentle moisturiser on skin and avoid very hot water. For dry eyes or mouth, ask a doctor.',
  Itching:'Avoid scratching and think about any new soap, food or medicine.',
  Numbness:'Change position. If it is sudden or one-sided, get help immediately.',
  Weakness:'Avoid heavy use. Sudden weakness needs urgent care.',
  Injury:'Stop using the part. Do not force movement if you suspect a fracture.'
};
for (const s in SYMPTOMS) {
  const b = document.createElement('button');
  b.textContent = s; b.setAttribute('aria-pressed', false); b.onclick = () => advise(b, s);
  $('symptoms').append(b);
}
function advise(btn, s) {
  [...$('symptoms').children].forEach(x => x.setAttribute('aria-pressed', x === btn));
  const {name, layer} = selected.userData;
  const area = AREA.find(([r]) => r.test(name))?.[1] ?? (layer === 'skin' ? 'skin' : name.replace(/\s*\(.*?\)/g, ''));
  const q = encodeURIComponent(`${area} ${s.toLowerCase()}`);
  const remedy = encodeURIComponent(`${area} ${s.toLowerCase()} causes remedies when to see a doctor`);
  const link = (url, t) => `<a href="${url}" target="_blank" rel="noopener">${t}</a>`;
  $('advice').innerHTML = `<p style="margin-top:10px">${SYMPTOMS[s] ?? ''}</p>
    <p class="warn">Chest pain, trouble breathing, sudden one-sided numbness or weakness, heavy bleeding or a severe injury: call an ambulance (102 in Nepal) now. If it is severe, worsening or lasts more than a few days, see a doctor.</p>`
    + link(`https://vsearch.nlm.nih.gov/vivisimo/cgi-bin/query-meta?v%3Aproject=medlineplus&v%3Asources=medlineplus-bundle&query=${q}`, 'Read on MedlinePlus')
    + link(`https://www.nhs.uk/search/results?q=${q}`, 'Read on NHS')
    + link(`https://www.google.com/search?q=${remedy}`, 'Search Google');
}

function ask() {
  const text = $('query').value.trim();
  if (!selected || !text) return;
  const known = Object.keys(SYMPTOMS).find(k => k.toLowerCase() === text.toLowerCase());
  advise(null, known ?? text);
  window.open($('advice').querySelector('a:last-child').href, '_blank', 'noopener');
}
$('go').onclick = ask;
$('query').onkeydown = e => { if (e.key === 'Enter') ask(); };

// ---------- selection ----------
function paint(m, on, xray) {
  if (!m) return;
  m.userData.xray = on && xray;
  m.material.color.set(on ? 0xffffff : m.userData.color);
  m.material.emissive.set(on ? 0x666666 : 0);
  m.material.depthTest = !m.userData.xray;   // search results show through other layers
  m.renderOrder = m.userData.xray ? 10 : 0;
}
function select(mesh, xray = false) {
  paint(selected, false);
  selected = mesh; paint(mesh, true, xray); isolated &&= !!mesh;
  $('help').hidden = !mesh; $('advice').innerHTML = ''; $('query').value = '';
  $('info').classList.toggle('empty', !mesh);
  [...$('symptoms').children].forEach(x => x.setAttribute('aria-pressed', false));
  if (mesh) {
    const {name, layer} = mesh.userData;
    $('name').textContent = name;
    $('desc').textContent = INFO.find(([r]) => r.test(name))?.[1] ?? LAYER_INFO[layer];
  } else {
    $('name').textContent = 'Tap a body part';
    $('desc').textContent = 'Drag to rotate, scroll or pinch to zoom, right-drag to move.';
  }
  apply();
}
$('close').onclick = () => select(null);

const ray = new THREE.Raycaster();
const pick = e => {
  ray.setFromCamera(new THREE.Vector2(e.clientX/innerWidth*2 - 1, 1 - e.clientY/innerHeight*2), camera);
  return ray.intersectObjects(meshes.filter(shown), false)[0]?.object;
};
let down, last = 0;
const el = renderer.domElement;
el.onpointerdown = e => { down = [e.clientX, e.clientY]; $('tip').hidden = true; };
el.onpointerup = e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 5) select(pick(e) ?? null); down = null; };
el.onpointermove = e => {
  if (down || e.pointerType !== 'mouse' || e.timeStamp - last < 90) return;
  last = e.timeStamp;
  const hit = pick(e), tip = $('tip');
  el.style.cursor = hit ? 'pointer' : 'grab'; tip.hidden = !hit;
  if (hit) { tip.textContent = hit.userData.name; tip.style.left = e.clientX + 14 + 'px'; tip.style.top = e.clientY + 14 + 'px'; }
};
el.onpointerleave = () => $('tip').hidden = true;

// ---------- search ----------
for (const n of new Set(meshes.map(o => o.userData.name))) $('names').append(new Option(n));
$('search').onchange = e => {
  const q = e.target.value.trim().toLowerCase(); if (!q) return;
  const ok = o => !(sex === 'female' ? MALE.test(o.userData.name) : o.userData.extra);
  const list = meshes.filter(ok);
  const m = list.find(o => o.userData.name.toLowerCase() === q) ?? list.find(o => o.userData.name.toLowerCase().replace(/ \((left|right)\)/, '') === q) ?? list.find(o => o.userData.name.toLowerCase().includes(q));
  if (!m) { e.target.setCustomValidity('No part found. Try another name.'); e.target.reportValidity(); return; }
  if (!m.userData.extra) { groups[m.userData.layer].visible = true; sync(); }
  isolated = false; select(m, true);
  const c = new THREE.Box3().setFromObject(m).getCenter(V());
  fly(c, c.clone().add(V(0, 0, c.z < -.05 ? -1.2 : 1.2)));
};
$('search').oninput = e => e.target.setCustomValidity('');

sync(); mark('Muscles'); apply(); $('info').classList.add('empty');
camera.position.z = far(); $('load').remove();
addEventListener('resize', () => {
  camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
const clock = new THREE.Clock(), tmp = V();
let spread = 0;
renderer.setAnimationLoop(() => {
  const k = still ? 1 : 1 - Math.exp(-8 * clock.getDelta());
  if (goal) {
    controls.target.lerp(goal.target, k); camera.position.lerp(goal.pos, k);
    if (camera.position.distanceTo(goal.pos) < .005) goal = null;
  }
  if (Math.abs(expand - spread) > .0005) {
    spread += (expand - spread) * k;
    parts.forEach(n => n.position.copy(n.userData.base).addScaledVector(n.userData.off, spread));
    female.children.forEach(m => { if (!m.userData.cover) m.position.copy(m.userData.base).add(tmp.set(0, 0, spread * .6)); });
  }
  controls.update(); renderer.render(scene, camera);
});