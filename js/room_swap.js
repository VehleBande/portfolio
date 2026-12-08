// Helpers for the baked room (assets/room.glb). Import next to room.js:
//   import { prepareBakedRoom, swapPicture, animateRoomFX, loadRocket } from './room_swap.js';
// The room is pre-lit (baked in Blender), so its materials are unlit (MeshBasicMaterial) and must not be tone-mapped again.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const tl = new THREE.TextureLoader();
const loadTex = url => new Promise((res, rej) => tl.load(url, t => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; res(t); }, undefined, rej));

// Base folder for swappable pictures (relative to the site root).
export const SWAP_DIR = new URL('../assets/swap/', import.meta.url).href;
// Which mesh shows which picture, and whether it sits in room lighting (gets the baked light map).
export const SWAPS = {
  rug:       { mesh: 'Rug',             light: 'rug_light.jpg' },
  cv:        { mesh: 'CV_Paper',        tint: 0.92 },   // no light map: white paper under the desk light blew out and hid the text
  hologram:  { mesh: 'Hologram_Screen'                          },
  collage_1: { mesh: 'Collage_Img_1', fit: true }, // wide banner at the top
  collage_2: { mesh: 'Collage_Img_2', fit: true },
  collage_3: { mesh: 'Collage_Img_3', fit: true },
  collage_4: { mesh: 'Collage_Img_4', fit: true }, // the big square one
  collage_5: { mesh: 'Collage_Img_5', fit: true },
};

export function prepareBakedRoom(root){
  root.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = false;          // shadows are already in the bake
    const m = o.material;
    m.toneMapped = false;                            // baked colours already went through Blender's AgX look
    if (/^FX_|Space_Planet_.*Atmosphere|Swap_Hologram/.test(m.name)) { m.depthWrite = false; }
    if (/^FX_Neon|^FX_Thruster|^FX_Rocket/.test(m.name)) { m.blending = THREE.AdditiveBlending; m.transparent = true; }
    if (m.map && /^FX_Neon/.test(m.name)) { m.map.wrapS = THREE.RepeatWrapping; }
  });
}

// Replace a picture at any time, e.g. swapPicture(room, 'rug', 'assets/swap/rug.png')
//   or a collage slot with a project cover: swapPicture(room, 'collage_4', project.cover)
export async function swapPicture(root, key, url, crop){
  const s = SWAPS[key]; const mesh = root.getObjectByName(s.mesh); if (!mesh) return;
  const tex = await loadTex(url);
  const mat = mesh.material.clone();
  tex.channel = mesh.material.map ? mesh.material.map.channel : 0;   // the rug uses its own pattern UV (2nd UV set)
  mat.map = tex;
  if (s.light) { const lm = await loadTex(SWAP_DIR + s.light); lm.channel = tex.channel; mat.lightMap = lm; mat.lightMapIntensity = s.lightIntensity ?? 2.0; } // light maps are stored at half strength
  if (s.tint) { mat.lightMap = null; mat.color.setScalar(s.tint); }
  if (s.fit) { tex.userData.crop = crop || null; coverFit(tex, mesh); }
  mat.needsUpdate = true; mesh.material = mat;
}

// Fill the frame like CSS background-size: cover (frames have their own 0..1 UVs).
// crop = { x, y, z }: x/y pick the visible part (0 = left/top, 0.5 = centre, 1 = right/bottom), z zooms in (1 = just fills).
function coverFit(t, mesh){
  mesh.geometry.computeBoundingBox(); const b = mesh.geometry.boundingBox; const s = new THREE.Vector3(); b.getSize(s);
  const aspect = Math.max(s.x, s.z) / s.y;   // frames hang on walls: width runs along x or z, height along y
  const ia = t.image.width / t.image.height, c = t.userData.crop || {}, z = Math.max(1, +c.z || 1);
  const x = c.x ?? 0.5, y = c.y ?? 0.5;
  let rx = 1, ry = 1;
  if (ia > aspect) rx = aspect / ia; else ry = ia / aspect;
  rx /= z; ry /= z;
  t.repeat.set(rx, ry); t.offset.set((1 - rx) * x, (1 - ry) * y);
}
// Move or zoom a collage picture that is already in place (no reload), e.g. from the admin's frame editor.
export function cropPicture(root, key, crop){
  const s = SWAPS[key]; const mesh = root.getObjectByName(s?.mesh); const t = mesh?.material?.map;
  if (!s?.fit || !t?.image) return;
  t.userData.crop = crop || null; coverFit(t, mesh);
}

// Call every frame with elapsed seconds: RGB band running round the floor + shelf neon, flickering thruster flames.
export function animateRoomFX(root, t){
  if (!root.userData.fx) root.userData.fx = {
    neon: ['Neon_Flow_Floor', 'Neon_Flow_Shelf'].map(n => root.getObjectByName(n)).filter(Boolean),
    flames: root.getObjectByName('Thruster_Flames')
  };
  const { neon, flames } = root.userData.fx;
  for (const n of neon) if (n.material.map) n.material.map.offset.x = -(t * 0.08 % 1);   // same speed as Blender (one loop / 12.5 s)
  if (flames) {
    const k = 0.85 + 0.1 * Math.sin(t * 31) + 0.05 * Math.sin(t * 57.3);
    flames.material.opacity = k; flames.material.transparent = true;
    if (flames.material.map) flames.material.map.offset.y = 0.03 * Math.sin(t * 23);
  }
}

// The rocket that orbits the room (baked path animation, loops forever).
export async function loadRocket(scene){
  const l = new GLTFLoader();
  const g = await l.loadAsync(new URL('../assets/rocket_orbit.glb', import.meta.url).href).catch(() => loadEmbeddedGltf(l, new URL('../assets/rocket_orbit.gltf.json', import.meta.url).href));
  scene.add(g.scene);
  const mixer = new THREE.AnimationMixer(g.scene);
  g.animations.forEach(a => mixer.clipAction(a).play());
  g.scene.traverse(o => { if (o.isMesh && o.material.name === 'FX_Rocket_Flame') { o.material.transparent = true; o.material.depthWrite = false; o.material.blending = THREE.AdditiveBlending; } });
  return mixer;   // in your loop: mixer.update(dt)
}

// Preview builds (where .glb files can't be served) ship models as glTF JSON with the binary embedded as base64.
// Some hosts block fetching data: URLs, so decode it here and hand the loader a .glb in memory.
export async function loadEmbeddedGltf(loader, url){
  const j = await (await fetch(url)).json();
  const b64 = j.buffers[0].uri.split(',')[1]; delete j.buffers[0].uri;
  const raw = atob(b64), bin = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bin[i] = raw.charCodeAt(i);
  let js = new TextEncoder().encode(JSON.stringify(j));
  const jl = Math.ceil(js.length / 4) * 4, bl = Math.ceil(bin.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + jl + 8 + bl), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4E4F534A, true);
  out.fill(0x20, 20, 20 + jl); out.set(js, 20);
  dv.setUint32(20 + jl, bl, true); dv.setUint32(24 + jl, 0x004E4942, true);
  out.set(bin, 28 + jl);
  return loader.parseAsync(out.buffer, '');
}
