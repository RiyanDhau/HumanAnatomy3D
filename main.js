import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {INFO, LAYER_INFO} from './info.js';

const LAYERS = {skin:0xc99a7e, muscles:0xa8463d, skeleton:0xe6dac0, nerves:0xe8c64a, arteries:0xc0272d, veins:0x3a62b8, organs:0xb5706a};
const $ = id => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({antialias:true, alpha:true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment()).texture;
const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(2, 3, 3); scene.add(sun);
const camera = new THREE.PerspectiveCamera(35, innerWidth/innerHeight, .01, 50);
camera.position.set(0, .9, 3.6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, .9, 0);
const body = new THREE.Group(); scene.add(body);
const groups = {}, parts = [];
let selected = null;

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
await Promise.all(Object.entries(LAYERS).map(async ([id, color]) => {
  const gltf = await loader.loadAsync(`models/${id}.glb`);
  for (const node of [...gltf.scene.children]) {
    const i = gltf.parser.associations.get(node)?.nodes;
    const name = (gltf.parser.json.nodes[i]?.name ?? node.name)
      .replace(/\.l$/i, ' (left)').replace(/\.r$/i, ' (right)').replace(/_/g, ' ');
    node.traverse(o => {
      if (!o.isMesh) return;
      o.material = new THREE.MeshStandardMaterial({color, roughness:.55});
      o.userData = {name, layer:id, node};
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
  n.userData = {base:n.position.clone(), off:off.divideScalar(s)};
}

for (const id in LAYERS) {
  groups[id].visible = id === 'muscles' || id === 'skeleton';
  const l = document.createElement('label');
  l.innerHTML = `<input type="checkbox" ${groups[id].visible ? 'checked' : ''}> ${id[0].toUpperCase() + id.slice(1)}`;
  l.firstChild.onchange = e => groups[id].visible = e.target.checked;
  $('layers').append(l);
}
$('load').remove();
const MODES = {'Full body':['skin'], Muscular:['muscles','skeleton'], Skeletal:['skeleton'], Nervous:['nerves','skeleton'], Circulatory:['arteries','veins','skeleton'], Organs:['organs','skeleton']};
const boxes = () => [...$('layers').querySelectorAll('input')];
const mark = name => [...$('modes').children].forEach(b => b.setAttribute('aria-pressed', b.textContent === name));
for (const [name, on] of Object.entries(MODES)) {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => {
    Object.keys(LAYERS).forEach((id, i) => groups[id].visible = boxes()[i].checked = on.includes(id));
    $('all').click(); mark(name);
  };
  $('modes').append(b);
}
mark('Muscular');
$('layers').addEventListener('change', () => mark());
const DIR = {Front:[0,1], Back:[0,-1], Left:[1,0], Right:[-1,0]};  // the body's own left and right
for (const b of $('views').children) b.onclick = () => {
  const [x, z] = DIR[b.textContent];
  controls.target.set(0, .9, 0); camera.position.set(x*3.6, .9, z*3.6);
};
$('ex').oninput = e => parts.forEach(n => n.position.copy(n.userData.base).addScaledVector(n.userData.off, +e.target.value));
$('iso').onclick = () => selected && body.traverse(o => { if (o.isMesh) o.visible = o.userData.node === selected.userData.node; });
$('all').onclick = () => body.traverse(o => { if (o.isMesh) o.visible = true; });

const ray = new THREE.Raycaster();
let down;
renderer.domElement.onpointerdown = e => down = [e.clientX, e.clientY];
renderer.domElement.onpointerup = e => {
  if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  ray.setFromCamera(new THREE.Vector2(e.clientX/innerWidth*2 - 1, 1 - e.clientY/innerHeight*2), camera);
  const hit = ray.intersectObjects(Object.values(groups).filter(g => g.visible)).find(h => h.object.visible);
  selected?.material.emissive.set(0);
  selected = hit?.object;
  if (!selected) return;
  selected.material.emissive.set(0x1f8f7a);
  const {name, layer} = selected.userData;
  $('name').textContent = name;
  $('desc').textContent = INFO.find(([r]) => r.test(name))?.[1] ?? LAYER_INFO[layer];
};
addEventListener('resize', () => {
  camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
