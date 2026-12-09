// The 3D room: Ayush's baked Blender room (assets/room.glb) floating in space.
// Clickable objects are empties named click_* in the .glb. Their section is set in TARGETS.
// Pictures on the rug, CV, hologram and collage come from content/site.json ("room") and can change any time.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { prepareBakedRoom, swapPicture, cropPicture, animateRoomFX, loadRocket, loadEmbeddedGltf } from './room_swap.js';

// object name -> [section to open, hover label]
export const TARGETS = {
  click_about:     ['about',         'About me'],
  click_console:   ['games',         'Game dev projects'],
  click_collage:   ['work:featured', 'My 3D work'],
  click_plushie:   ['commercial',    'My commercial model'],
  click_phone:     ['contact',       'Contact me'],
  click_clipboard: ['cv',            'My CV'],
  click_bookshelf: ['inspires',      'What inspires me'],
  click_window:    ['learning',      'Now learning'],
  click_box:       ['work:start',    'Where it started']
};

const TARGET = new THREE.Vector3(0.1, 1.0, -0.1);
const FINAL = new THREE.Vector3(8.2, 6.8, 7.5);
const START = new THREE.Vector3(30, 24, 28);
// Bloom: these materials are pushed above 1.0 so only they glow (neon, flames, hologram)
const GLOW = { FX_Neon_Flow: 1.12, FX_Thruster_Flame: 2.2, FX_Rocket_Flame: 2, Swap_Hologram: 1.05, Rocket_Neon_Rocket: 1.2 };
const BLOOM = { strength: 0.3, radius: 0.3, threshold: 1.0 };
// The exported flame texture fades to nothing for half its length; in Blender the emission + bloom filled the whole cone.
// Rebuild it so the flame is visible end to end: soft blue at the root, white-hot at the tip (v runs root -> tip).
function fullerFlames(mesh, [edge, mid, core]){
  if (!mesh?.material?.map) return;
  const c = document.createElement('canvas'); c.width = 8; c.height = 256;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, edge + '66'); g.addColorStop(0.35, mid + 'cc'); g.addColorStop(0.8, core); g.addColorStop(1, core);
  x.fillStyle = g; x.fillRect(0, 0, 8, 256);
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace;
  mesh.material.map = t; mesh.material.needsUpdate = true;
}
// The neon ring's travelling band: cyan base with a deep blue wave running round it (the export had white + orange)
// The floor ring's last segment runs its UVs from ~0.97 back to 0, squeezing the whole gradient into one patch.
// Split it off and push those UVs past 1 so the band flows straight across the join.
function fixNeonSeam(root){
  const m = root.getObjectByName('Neon_Flow_Floor'); if (!m?.geometry) return;
  const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i += 3) {
    const u = [uv.getX(i), uv.getX(i + 1), uv.getX(i + 2)];
    if (Math.max(...u) - Math.min(...u) > 0.5) for (let k = 0; k < 3; k++) if (u[k] < 0.5) uv.setX(i + k, u[k] + 1);
  }
  uv.needsUpdate = true; m.geometry = g;
}
function neonBand(root, base, band){
  const c = document.createElement('canvas'); c.width = 512; c.height = 4;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 512, 0);
  g.addColorStop(0, base); g.addColorStop(0.36, base); g.addColorStop(0.5, band); g.addColorStop(0.64, base); g.addColorStop(1, base);
  x.fillStyle = g; x.fillRect(0, 0, 512, 4);
  root.traverse(o => {
    if (!o.isMesh || !/^FX_Neon/.test(o.material?.name) || !o.material.map) return;
    const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
    o.material.map = t; o.material.needsUpdate = true;
  });
}
// The curved tube light above the bed. The room is baked and unlit, so its light is faked:
// a glowing strip under the bar (blooms), a warm wash on the wall below it, and a faint light sheet falling into the room.
// Points trace the bar in room space (Blender metres), measured from the export.
const TUBE = [[-1.43, 2.6, 1.35], [-1.36, 2.69, 0.99], [-1.24, 2.77, 0.49], [-1.18, 2.775, -0.09], [-1.29, 2.655, -0.84], [-1.4, 2.555, -1.21]];
function gradTex(stops, w = 4, h = 128, horizontalFade = false){
  const c = document.createElement('canvas'); c.width = horizontalFade ? 128 : w; c.height = h;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, h);
  stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, c.width, h);
  if (horizontalFade) { x.globalCompositeOperation = 'destination-in'; const f = x.createLinearGradient(0, 0, c.width, 0); f.addColorStop(0, '#0000'); f.addColorStop(0.2, '#000f'); f.addColorStop(0.8, '#000f'); f.addColorStop(1, '#0000'); x.fillStyle = f; x.fillRect(0, 0, c.width, h); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function addTubeLight(room){
  // the tube itself is Ayush's baked panel; this only adds the light it throws
  const curve = new THREE.CatmullRomCurve3(TUBE.map(([x, y, z]) => new THREE.Vector3(x + 0.02, y - 0.03, z)));
  const add = (mesh, name) => { mesh.name = name; mesh.renderOrder = 2; room.add(mesh); };
  const glowMat = (stops, opacity, fadeX) => new THREE.MeshBasicMaterial({ map: gradTex(stops, 4, 128, fadeX), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  // light sheet: hangs from the bar and spills down onto the bed, fading as it goes
  const n = 48, pos = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const p = curve.getPoint(i / n);
    pos.push(p.x, p.y, p.z, -0.3, 0.02, p.z * 0.95); uv.push(i / n, 0, i / n, 1);
    if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  add(new THREE.Mesh(g, glowMat([[0, '#fff0d8'], [0.25, '#ffe2b85e'], [0.6, '#ffdcb02e'], [0.9, '#ffd6a810'], [1, '#00000000']], 0.7, true)), 'Tube_Light_Sheet');
  // warm wash down the wall behind the bed, all the way to the mattress
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.35), glowMat([[0, '#ffe7c4'], [0.4, '#ffe2b860'], [0.85, '#ffdcb020'], [1, '#00000000']], 0.45, true));
  wash.rotation.y = Math.PI / 2; wash.position.set(-1.465, 1.6, 0.07); add(wash, 'Tube_Light_Wash');
  // soft pool of light on the bed itself
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), rg = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, '#ffd9a8'); rg.addColorStop(0.45, '#ffcf9466'); rg.addColorStop(1, '#00000000');
  x.fillStyle = rg; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.6), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.24, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  pool.rotation.x = -Math.PI / 2; pool.position.set(-1.05, 0.5, 0.1); add(pool, 'Tube_Light_Pool');
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 2.8), pool.material.clone());
  floor.material.opacity = 0.18; floor.rotation.x = -Math.PI / 2; floor.position.set(-0.4, 0.025, 0.1); add(floor, 'Tube_Light_Floor');
}
// Extra hit areas and markers. The porthole's glass is empty, so a hidden disc fills it to make the whole window clickable.
function addHitHelpers(room){
  const win = room.getObjectByName('click_window');
  if (win) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.15, 48), new THREE.MeshBasicMaterial({ visible: false }));
    disc.name = 'Window_Hit'; disc.position.set(0, 1.53, -1.22); room.add(disc); win.attach(disc);
  }
  return null;   // the contact badge over the phone was removed at Ayush's request
}
function boostGlow(root){ root.traverse(o => { const k = o.isMesh && GLOW[o.material?.name]; if (k && !o.userData.glow) { o.material.color.multiplyScalar(k); o.userData.glow = k; } }); }

// Paths resolve from the site root, so the room also loads inside /admin.
const ROOT = new URL('../', import.meta.url).href;
const abs = u => new URL(u, ROOT).href;
// Default picture for each swap slot (what the bake shipped with).
const DEFAULT_PIC = { rug: 'rug.jpg', cv: 'cv.png', hologram: 'hologram.png', collage_1: 'collage_1.png', collage_2: 'collage_2.png', collage_3: 'collage_3.png', collage_4: 'collage_4.png', collage_5: 'collage_5.png' };

export async function startRoom(canvas, opts){
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d0b1f');
  // Space look: a smaller moon, faint nebula, tinted stars, a lit gas giant, asteroids and drifting dust.
  addStars(scene, true);
  addNebula(scene);
  const debris = addDebris(scene);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 400);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  let focus = null;   // the focus view (see focusOn below)
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(TARGET);
  controls.enablePan = false;
  controls.enableDamping = true;
  // full sweep from the left wall view to the right wall view, and right up to a top-down view.
  // Zooming in is limited by the room's box (see keepOutside), so the camera never ends up inside a wall.
  controls.minAzimuthAngle = -0.03; controls.maxAzimuthAngle = Math.PI / 2 + 0.03;
  controls.minPolarAngle = 0.03; controls.maxPolarAngle = 1.52;
  controls.minDistance = 2; controls.maxDistance = 20;
  controls.zoomSpeed = 1.2;

  // load the room (Draco decoder files ship with the site in js/draco/).
  // WebAssembly decoder first; the plain-JS one is a fallback for browsers or hosts that block wasm.
  let dracoType = 'wasm';
  const loadRoom = async type => {
    const draco = new DRACOLoader().setDecoderPath(new URL('./draco/', import.meta.url).href).setDecoderConfig({ type });
    const loader = new GLTFLoader().setDRACOLoader(draco);
    dracoType = type;
    try { return await loader.loadAsync(ROOT + 'assets/room.glb', e => opts.onProgress?.(e.loaded)); }
    catch (err) { opts.onProgress?.(0); return await loadEmbeddedGltf(loader, ROOT + 'assets/room.gltf.json'); } // preview builds ship the room as embedded glTF
    finally { draco.dispose(); }
  };
  let gltf;
  try { gltf = await loadRoom('wasm'); } catch (err) { console.warn('wasm Draco failed, using JS decoder', err); gltf = await loadRoom('js'); }
  const room = gltf.scene;
  prepareBakedRoom(room);
  boostGlow(room);
  fullerFlames(room.getObjectByName('Thruster_Flames'), ['#5f8cff', '#bcd4ff', '#ffffff']);
  fixNeonSeam(room); neonBand(room, '#3cdccc', '#1230c8');
  // addTubeLight(room);  // removed at Ayush's request (fake light did not look good)
  // the collage pictures sit exactly on the wall surface; lift them off it so the wall can't hide them
  for (let i = 1; i <= 5; i++) { const m = room.getObjectByName('Collage_Img_' + i); if (m) m.position.x += 0.012; }
  for (const n of ['Planet_2_Ice', 'Planet_2_Atmosphere']) room.getObjectByName(n)?.scale.multiplyScalar(0.55);
  litPlanets(room, scene);
  scene.add(room);
  let rocketMixer = null;
  loadRocket(scene).then(m => { rocketMixer = m; boostGlow(scene); }).catch(err => console.warn('rocket', err));

  // swap in pictures from content/site.json; empty values keep what's baked in
  const sw = opts.swaps || {};
  const jobs = [];
  for (const key of ['rug', 'cv', 'hologram']) if (sw[key]) jobs.push(swapPicture(room, key, abs(sw[key])));
  if (!sw.cv) jobs.push(swapPicture(room, 'cv', ROOT + 'assets/swap/cv.png'));   // the baked CV came out washed out; re-light the clean picture
  (sw.collage || []).slice(0, 5).forEach((url, i) => { if (url) jobs.push(swapPicture(room, 'collage_' + (i + 1), abs(url), sw.collageCrop?.[i])); });
  (await Promise.allSettled(jobs)).forEach(r => r.status === 'rejected' && console.warn('picture swap failed', r.reason));

  const animHelpers = addHitHelpers(room);
  // clickables: each gets its own materials so it can light up on its own
  const clickables = [];
  room.traverse(o => {
    if (!TARGETS[o.name]) return;
    const meshes = [];
    o.traverse(m => { if (m.isMesh && m.material?.color) { m.material = m.material.clone(); m.userData.base = m.material.color.clone(); meshes.push(m); } });
    clickables.push({ obj: o, meshes });
  });
  // the CV is white paper under bright baked light: keep it a touch darker and out of the glow pulse so its text stays readable
  const cvPaper = room.getObjectByName('CV_Paper');
  if (cvPaper?.userData.base) cvPaper.userData.calm = true;
  const holo = room.getObjectByName('Hologram_Screen');
  const beam = room.getObjectByName('Hologram_Beam');
  if (beam) beam.material.transparent = true;

  // The console and its dock are one mesh. Split it into connected pieces; the pieces below the
  // console (the dock and its light strip) become their own mesh so only the console floats.
  function splitDock(mesh){
    const g = mesh?.geometry; if (!g?.index) return mesh;
    const pos = g.attributes.position, idx = g.index.array, n = pos.count, par = new Int32Array(n).map((_, i) => i);
    const find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
    const join = (a, b) => { a = find(a); b = find(b); if (a !== b) par[b] = a; };
    for (let i = 0; i < idx.length; i += 3) { join(idx[i], idx[i + 1]); join(idx[i], idx[i + 2]); }
    const seen = new Map();
    for (let i = 0; i < n; i++) { const k = pos.getX(i).toFixed(4) + ',' + pos.getY(i).toFixed(4) + ',' + pos.getZ(i).toFixed(4); seen.has(k) ? join(seen.get(k), i) : seen.set(k, i); }
    const top = new Map();
    for (let i = 0; i < n; i++) { const r = find(i); top.set(r, Math.max(top.get(r) ?? -Infinity, pos.getY(i))); }
    const keep = [], dock = [];
    for (let i = 0; i < idx.length; i += 3) (top.get(find(idx[i])) < -0.03 ? dock : keep).push(idx[i], idx[i + 1], idx[i + 2]);
    if (!dock.length) return mesh;
    const dg = g.clone(); dg.setIndex(dock); g.setIndex(keep);
    const d = new THREE.Mesh(dg, mesh.material); d.name = 'Console_Dock';
    d.position.copy(mesh.position); d.quaternion.copy(mesh.quaternion); d.scale.copy(mesh.scale);
    mesh.parent.add(d);
    return mesh;
  }
  // the console and the plushie get a pivot at their base so they can bob and wiggle in place
  function pivotAtBase(o, atCentre){
    if (!o) return null;
    room.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(o), p = new THREE.Group();
    p.position.copy(o.parent.worldToLocal(new THREE.Vector3((b.min.x + b.max.x) / 2, atCentre ? (b.min.y + b.max.y) / 2 : b.min.y, (b.min.z + b.max.z) / 2)));   // box is in world space; the pivot lives in the parent's space
    o.parent.add(p); p.attach(o); p.userData.y = p.position.y;
    return p;
  }
  const consoleOnly = splitDock(room.getObjectByName('click_console_props'));
  // the console rocks about its own middle so it turns in place; the plushie rocks from its base
  const wiggly = [['click_console', true, consoleOnly], ['click_plushie', false]].map(([n, float, part]) => {
    const pivot = pivotAtBase(part || room.getObjectByName(n), !!part); const c = clickables.find(c => c.obj.name === n);
    if (!pivot || !c) return null;
    const axis = new THREE.Vector3(1, 0, 0).transformDirection(new THREE.Matrix4().extractRotation(pivot.parent.matrixWorld).invert());   // world X in the pivot's parent space
    return { pivot, c, float, w: 0, axis };
  }).filter(Boolean);

  // the chair hovers on its little thruster
  const chair = room.getObjectByName('Chair'); if (chair) chair.userData.y = chair.position.y;
  const chairFlame = chair?.getObjectByName('Chair_Thruster');
  if (chairFlame) { chairFlame.position.x = -0.008; chairFlame.position.z = -0.085; chairFlame.scale.setScalar(0.8); }   // centre of the round base (exported at the back)
  // plants sway a few degrees from the soil, each at its own pace
  const plants = [];
  room.traverse(o => { if (/^Plant_\d+_Leaves$/.test(o.name)) plants.push({ o, rx: o.rotation.x, rz: o.rotation.z, ph: plants.length * 1.7, sp: 0.7 + (plants.length % 4) * 0.15 }); });
  // hover reactions: some books slide out of the shelf; the trophy, gear and wrench rise out of the box
  const worldDir = (o, v) => { const p = o.parent; p.updateMatrixWorld(true); const a = p.worldToLocal(new THREE.Vector3(0, 0, 0)); return p.worldToLocal(v.clone()).sub(a); };
  const popOut = [];
  const shelf = room.getObjectByName('click_bookshelf');
  if (shelf) {
    const books = [];
    shelf.traverse(o => { if (/^Book_\d+$/.test(o.name)) { const b = new THREE.Box3().setFromObject(o); if (b.max.y - b.min.y > 0.05) books.push(o); } });
    books.filter((_, i) => i % 7 === 3).forEach((o, i) => popOut.push({ o, c: shelf, base: o.position.clone(), dir: worldDir(o, new THREE.Vector3(0, 0, 0.1)), delay: i * 0.06 }));
  }
  const box = room.getObjectByName('click_box');
  if (box) ['Box_Trophy', 'Box_Gear', 'Box_Wrench'].forEach((n, i) => {
    const o = box.getObjectByName(n); if (!o) return;
    popOut.push({ o, c: box, base: o.position.clone(), dir: worldDir(o, new THREE.Vector3(0, [0.12, 0.09, 0.1][i], 0)), delay: i * 0.08 });
  });
  popOut.forEach(p => p.w = 0);


  // zoom limit: the camera may come right up to the room but never inside it
  room.updateMatrixWorld(true);
  const roomBox = new THREE.Box3();
  ['Room_Static', 'Props_Static', ...Object.keys(TARGETS)].forEach(n => { const o = room.getObjectByName(n); if (o) roomBox.expandByObject(o); });
  const toCam = new THREE.Vector3();
  function keepOutside(){
    toCam.copy(camera.position).sub(controls.target).normalize();
    let tExit = Infinity;
    for (const a of ['x', 'y', 'z']) {
      const d = toCam[a]; if (Math.abs(d) < 1e-4) continue;
      tExit = Math.min(tExit, ((d > 0 ? roomBox.max[a] : roomBox.min[a]) - controls.target[a]) / d);
    }
    const want = Math.max(1.6, (isFinite(tExit) ? tExit : 0) + 0.45);
    controls.minDistance += (want - controls.minDistance) * 0.25;
  }

  // Hotspot dots: a small glowing dot on every clickable object, gently pulsing like a pin on a map.
  // They draw on top (no depth test) so they never hide behind furniture, and clicking one opens its object.
  const dotTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.22, '#fff1e2'); g.addColorStop(0.34, '#f08a50'); g.addColorStop(0.5, '#f08a5066'); g.addColorStop(1, '#f08a5000');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const ringTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'); x.beginPath(); x.arc(64, 64, 56, 0, Math.PI * 2); x.lineWidth = 6; x.strokeStyle = '#ffb08a'; x.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const hotspots = [];
  room.updateMatrixWorld(true);
  for (const c of clickables) {
    const o = c.obj, n = o.name, b = new THREE.Box3().setFromObject(o), at = b.getCenter(new THREE.Vector3());
    if (n === 'click_window') { const h = o.getObjectByName('Window_Hit'); if (h) h.getWorldPosition(at); at.y += 0.55; }
    else if (n === 'click_bookshelf') {   // a shelf to the right of the window, not the window's middle
      const bs = []; o.traverse(k => /^Book_\d+$/.test(k.name) && bs.push(k.getWorldPosition(new THREE.Vector3())));
      const right = bs.filter(v => v.x > at.x + 0.5 && v.y > b.min.y + 0.4 && v.y < b.max.y - 0.3);
      if (right.length) { at.set(0, 0, 0); right.forEach(v => at.add(v)); at.divideScalar(right.length); }
      at.z += 0.12;
    }
    else if (n !== 'click_collage') at.y = b.max.y + 0.07;
    const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, sizeAttenuation: false }));
    const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, sizeAttenuation: false }));
    dot.name = ring.name = 'Hotspot'; dot.renderOrder = ring.renderOrder = 10;
    dot.position.copy(at); ring.position.copy(at);
    room.add(dot); o.attach(dot); room.add(ring); o.attach(ring);   // they ride along when the console floats
    hotspots.push({ dot, ring, c, ph: hotspots.length * 0.9 });
  }

  // touchpads: two-finger drag orbits the room (pinch still zooms; a mouse wheel still zooms)
  let padUntil = 0;
  canvas.addEventListener('wheel', e => {
    if (e.ctrlKey) return;   // pinch
    const now = performance.now();
    const pad = e.deltaMode === 0 && (e.deltaX !== 0 || (e.wheelDeltaY !== undefined && e.wheelDeltaY !== 0 && Math.abs(e.wheelDeltaY) % 120 !== 0) || now < padUntil);
    if (!pad) return;
    padUntil = now + 400;
    const c = focus ? fControls : controls; if (!c.enabled) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const k = 2 * Math.PI / canvas.clientHeight;
    c._rotateLeft(-k * e.deltaX * 0.9); c._rotateUp(-k * e.deltaY * 0.9);   // content follows the fingers, like a drag
    c.autoRotate = false;
  }, { capture: true, passive: false });

  function resize(){
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); camera.aspect = w / h;
    if (focus) sizeFocus();
    camera.fov = w / h < 0.8 ? 58 : w / h < 1.2 ? 46 : 35; camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();

  // picking
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let hovered = null, down = null;
  function pick(e){
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(clickables.map(c => c.obj), true)[0];
    if (!hit) return null;
    let o = hit.object; while (o && !TARGETS[o.name]) o = o.parent;
    return clickables.find(c => c.obj === o) || null;
  }
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || focus) return;
    hovered = pick(e);
    canvas.style.cursor = hovered ? 'pointer' : 'grab';
    const r = canvas.getBoundingClientRect();
    opts.onHover(hovered ? TARGETS[hovered.obj.name][1] : null, e.clientX - r.left, e.clientY - r.top);
  });
  canvas.addEventListener('pointerleave', () => { hovered = null; opts.onHover(null); });
  canvas.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
  // Open on 'click', not 'pointerup': on phones the browser sends a click right after the finger lifts,
  // and if the sidebar had already opened, that click landed on whatever button was under the finger.
  canvas.addEventListener('click', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    if (focus) return;
    const c = pick(e); if (!c) return;
    hovered = null; opts.onHover(null);
    opts.onOpen(TARGETS[c.obj.name][0]);
    if (opts.canFocus?.()) focusOn(c.obj);
  });

  // ---------- focus view: the clicked object alone, under studio lights, orbitable in the space the sidebar leaves ----------
  const fScene = new THREE.Scene();
  fScene.background = new THREE.Color('#0d0b1f');
  // a soft studio environment so metals (the gold sales badge) reflect something instead of going dark
  fScene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  fScene.environmentIntensity = 0.45;
  addStars(fScene);
  fScene.add(new THREE.HemisphereLight('#c9ccff', '#1a1030', 0.9));            // soft fill
  const key = new THREE.DirectionalLight('#ffe6cc', 2.6); key.position.set(-3, 4, 5); fScene.add(key);   // warm key
  const rim = new THREE.DirectionalLight('#7fe0d6', 3.2); rim.position.set(3, 2.5, -5); fScene.add(rim); // cyan rim
  const fCam = new THREE.PerspectiveCamera(32, 1, 0.01, 400);
  const fControls = new OrbitControls(fCam, canvas);
  fControls.enabled = false; fControls.enablePan = false; fControls.enableDamping = true;
  fControls.autoRotateSpeed = 1.6;
  fControls.addEventListener('start', () => fControls.autoRotate = false);
  const studioMat = m => {
    if (!m.map || m.blending === THREE.AdditiveBlending || m.transparent) return m;
    return new THREE.MeshStandardMaterial({ map: m.map, color: m.color, roughness: 0.65, metalness: 0, emissive: '#ffffff', emissiveMap: m.map, emissiveIntensity: 0.35, side: m.side });
  };
  function plinth(r){
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 20, 128, 128, 128);
    g.addColorStop(0, '#1d2a52'); g.addColorStop(0.82, '#141a38'); g.addColorStop(0.9, '#7fe0d6'); g.addColorStop(0.93, '#14183300'); g.addColorStop(1, '#0d0b1f00');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 64), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; return m;
  }
  function fadeSwap(fn){
    canvas.style.transition = 'opacity .22s'; canvas.style.opacity = '0';
    setTimeout(() => { fn(); canvas.style.opacity = '1'; }, 230);
  }
  // Studio objects: one glb per click target with plain PBR textures (no baked light), made for these studio lights.
  // Falls back to a copy of the baked object if the file can't be loaded.
  const objCache = new Map(); let objLoader = null;
  function loadStudioObject(name){
    if (!objCache.has(name)) objCache.set(name, (async () => {
      objLoader ||= new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(new URL('./draco/', import.meta.url).href).setDecoderConfig({ type: dracoType }));
      let scene;
      try { scene = (await objLoader.loadAsync(ROOT + 'assets/objects/' + name + '.glb')).scene; }
      catch { try { scene = (await loadEmbeddedGltf(objLoader, ROOT + 'assets/objects/' + name + '.gltf.json')).scene; } catch (e) { console.warn('studio object', name, e); return null; } }
      trueColours(scene);
      return scene;
    })());
    return objCache.get(name);
  }
  // The plushie's fabric (sheen + a strong knit bump) under the cyan rim light washed its texture out to a pale, greyish red.
  // Show its own painted texture instead: no sheen, a fainter knit, and some of the texture glowing so its colours read true from every side.
  function trueColours(scene){
    scene.traverse(m => {
      const mat = m.material;
      if (!m.isMesh || mat?.name !== 'plushie_pbr' || !mat.map) return;
      // With Blender's AgX view transform (see the focus render) the fabric reads as it does in Blender; only the knit is softened a little.
      mat.normalScale?.setScalar(0.25);
      mat.needsUpdate = true;
    });
  }
  // the studio copy shows the same pictures (and collage crops) as the room
  function syncScreens(copy){
    for (const name of ['Hologram_Screen', 'CV_Paper', 'Collage_Img_1', 'Collage_Img_2', 'Collage_Img_3', 'Collage_Img_4', 'Collage_Img_5']) {
      const from = room.getObjectByName(name), to = copy.getObjectByName(name);
      if (!from?.material?.map || !to) continue;
      if (name.startsWith('Collage_Img') && !to.userData.lifted) { to.position.x += 0.012; to.userData.lifted = true; }   // same lift off the backing as in the room
      to.traverse(m => {
        if (!m.isMesh) return;
        m.material = m.material.clone(); m.material.map = from.material.map;
        if (name === 'CV_Paper') { m.material.color?.setScalar(0.85); if (m.material.emissive) { m.material.emissive.set('#000000'); m.material.emissiveMap = null; } m.material.roughness = 0.9; }
        else if (m.material.emissive) { m.material.emissive.set('#ffffff'); m.material.emissiveMap = from.material.map; m.material.emissiveIntensity = Math.max(0.6, m.material.emissiveIntensity || 0); }
        m.material.needsUpdate = true;
      });
    }
  }
  // Now learning: the reading lamps are switched on (glowing lens plus a warm light from each)
  function lampsOn(copy){
    copy.traverse(m => {
      if (!m.isMesh || m.material?.name !== 'VF_Reading_Lamp_Lens' || m.userData.lit) return;
      m.userData.lit = true;
      m.material = m.material.clone(); m.material.emissive?.set('#ffc98a'); m.material.emissiveIntensity = 2.2;
      // one light per lamp: split the lens vertices into left and right groups
      const pos = m.geometry.attributes.position; m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox, cx = (bb.min.x + bb.max.x) / 2, wide = bb.max.x - bb.min.x > 0.3;
      const sums = [new THREE.Vector3(), new THREE.Vector3()], n = [0, 0], v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); const k = wide && v.x > cx ? 1 : 0; sums[k].add(v); n[k]++; }
      sums.forEach((sum, k) => {
        if (!n[k]) return;
        const l = new THREE.PointLight('#ffc98a', 1.4, 2.2, 1.6);
        l.position.copy(sum.divideScalar(n[k])); l.position.y -= 0.08; m.add(l);
      });
    });
  }
  let focusReq = 0;
  async function focusOn(obj){
    const req = ++focusReq;
    const studio = await loadStudioObject(obj.name);
    if (req !== focusReq) return;
    fadeSwap(() => {
      if (focus) fScene.remove(focus.group);
      obj.updateWorldMatrix(true, true);
      let clone;
      if (studio) { clone = studio.clone(true); clone.position.set(0, 0, 0); syncScreens(clone); lampsOn(clone); }
      else {
        clone = obj.clone(true);
        const extra = []; clone.traverse(k => ['Hotspot', 'Window_Hit'].includes(k.name) && extra.push(k)); extra.forEach(k => k.removeFromParent());
        obj.matrixWorld.decompose(clone.position, clone.quaternion, clone.scale);
        clone.traverse(m => { if (m.isMesh) m.material = studioMat(m.material.clone()); });
        const paper = clone.getObjectByName('CV_Paper');   // keep the CV readable under the studio lights
        if (paper?.material.isMeshStandardMaterial) { paper.material.color.setScalar(0.5); paper.material.emissiveIntensity = 0.25; }
      }
      clone.updateMatrixWorld(true);
      const group = new THREE.Group(); group.add(clone);
      const box = new THREE.Box3().setFromObject(clone), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
      clone.position.sub(mid);
      const r = Math.max(size.x, size.y, size.z);
      const p = plinth(Math.max(size.x, size.z) * 0.85 + r * 0.15); p.position.y = -size.y / 2 - r * 0.02; group.add(p);
      fScene.add(group);
      const flat = size.y < r * 0.25;   // papers and other flat things are seen from above so they can be read
      const d = r / (2 * Math.tan(THREE.MathUtils.degToRad(fCam.fov) / 2)) * (flat ? 1.45 : 1.9);
      if (flat) fCam.position.set(d * 0.2, d * 0.95, d * 0.3); else fCam.position.set(d * 0.62, d * 0.38, d * 0.68);
      fControls.target.set(0, 0, 0);
      fControls.minDistance = d * 0.35; fControls.maxDistance = d * 2.5;
      fControls.autoRotate = !calm;
      focus = { group };
      controls.enabled = false; fControls.enabled = true;
      canvas.style.cursor = 'grab';
      sizeFocus();
    });
  }
  function unfocus(){
    focusReq++;
    if (!focus) return;
    fadeSwap(() => {
      fScene.remove(focus.group); focus = null;
      fControls.enabled = false; controls.enabled = true;
      renderer.setScissorTest(false); renderer.setViewport(0, 0, canvas.clientWidth, canvas.clientHeight);
      glideFrom.copy(camera.position).sub(TARGET).multiplyScalar(1.35).add(TARGET); glideT = 0;   // glide back in to the room
    });
  }
  function sizeFocus(){
    const w = Math.max(1, canvas.clientWidth - (opts.sidebarWidth?.() || 0)), h = canvas.clientHeight;
    fCam.aspect = w / h; fCam.updateProjectionMatrix();
    return [w, h];
  }
  let glideT = 1; const glideFrom = new THREE.Vector3(), glideTo = new THREE.Vector3();

  // loop
  let running = true, flyT = calm ? 1 : 0;
  camera.position.copy(calm ? FINAL : START);
  const clock = new THREE.Clock();
  function frame(){
    if (!running) return;
    const dt = Math.min(clock.getDelta(), 0.1), t = clock.elapsedTime;
    if (flyT < 1) { flyT = Math.min(1, flyT + dt / 2.2); const k = 1 - (1 - flyT) ** 3; camera.position.lerpVectors(START, FINAL, k); }
    if (!calm) {
      room.position.y = Math.sin(t * 0.6) * 0.03;
      animateRoomFX(room, t); animHelpers?.(t, canvas.clientWidth < 760);
      if (chair) chair.position.y = chair.userData.y + 0.03 + 0.025 * Math.sin(t * 1.4);
      for (const p of plants) p.o.rotation.z = p.rz + 0.05 * Math.sin(t * p.sp + p.ph);
      for (const p of popOut) {
        const on = hovered && hovered.obj === p.c ? 1 : 0;
        p.w += (on - p.w) * Math.min(1, dt * (on ? 7 : 5));
        const w = Math.max(0, Math.min(1, p.w * 1.3 - p.delay * 2)), e = w * w * (3 - 2 * w);
        p.o.position.copy(p.base).addScaledVector(p.dir, e);
      }
      for (const wg of wiggly) {
        wg.w += ((wg.c === hovered ? 1 : 0) - wg.w) * Math.min(1, dt * 6);
        const w = wg.w, p = wg.pivot;
        p.position.y = p.userData.y + (wg.float ? 0.03 + 0.025 * Math.sin(t * 1.6) : 0);   // idle: straight up and down only
        p.quaternion.setFromAxisAngle(wg.axis, w * 0.14 * Math.sin(t * 10));               // hover: a small rock about Blender's X axis
      }
      rocketMixer?.update(dt);
      debris?.(t, dt);
      if (beam) beam.material.opacity = 0.75 + 0.2 * Math.sin(t * 2.3);
    }
    // a soft pulse says "click me"; hovering lights it up; the hologram flickers
    for (const c of clickables) {
      const k = c === hovered ? 1.35 : 1 + 0.07 * (0.5 + 0.5 * Math.sin(t * 2.4));
      for (const m of c.meshes) {
        const f = m === holo && !calm ? 0.94 + 0.04 * Math.sin(t * 3.1) + 0.02 * Math.sin(t * 17) : 1;
        m.material.color.copy(m.userData.base).multiplyScalar(m.userData.calm ? (c === hovered ? 1.12 : 1) : k * f);
      }
    }
    if (focus) {
      fControls.update();
      const [w, h] = sizeFocus();
      renderer.setScissorTest(true); renderer.setScissor(0, 0, w, h); renderer.setViewport(0, 0, w, h);
      const tm = renderer.toneMapping, te = renderer.toneMappingExposure;
      renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.3;   // Blender's own view transform, so objects look as they do in Blender
      renderer.render(fScene, fCam);
      renderer.toneMapping = tm; renderer.toneMappingExposure = te;
      renderer.setScissorTest(false);
    } else {
      if (glideT < 1) { glideT = Math.min(1, glideT + dt / 0.9); const k = 1 - (1 - glideT) ** 3; glideTo.copy(glideFrom).sub(TARGET).multiplyScalar(1 / 1.35).add(TARGET); camera.position.lerpVectors(glideFrom, glideTo, k); }
      keepOutside();
      controls.update();
      for (const h of hotspots) {
        const k = ((t * 0.7 + h.ph) % 1.6) / 1.6, hov = h.c === hovered;
        h.dot.scale.setScalar((hov ? 0.026 : 0.018) * (1 + 0.12 * Math.sin(t * 3 + h.ph)));
        h.ring.scale.setScalar(0.012 + k * 0.026); h.ring.material.opacity = 0.7 * (1 - k);   // sizes are a share of the screen height, so dots read the same at any zoom
      }
      composer.render(dt);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  opts.onReady?.();
  setTimeout(() => Object.keys(TARGETS).forEach(n => loadStudioObject(n)), 2500);
  let focusedName = null;
  return {
    focusOn, unfocus,
    // admin helpers: swap a picture live (empty url = the baked default) and isolate an object by name
    async swap(key, url, crop){
      await swapPicture(room, key, url ? abs(url) : ROOT + 'assets/swap/' + DEFAULT_PIC[key], crop);
      if (focus && focusedName) focusOn(room.getObjectByName(focusedName));
    },
    crop(key, c){ cropPicture(room, key, c); },
    focusName(name){ const o = room.getObjectByName(name); if (o) { focusedName = name; focusOn(o); } },
    unfocusAll(){ focusedName = null; unfocus(); },
    hover(name){ hovered = clickables.find(c => c.obj.name === name) || null; },   // lets a page (or a test) show an object's hover reaction
    pause(){ running = false; },
    resume(){ if (!running) { running = true; clock.getDelta(); requestAnimationFrame(frame); } }
  };
}

function addStars(scene, tinted){
  let s = 11; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  const pts = [], cols = [];
  const tints = ['#ffffff', '#ffffff', '#ffffff', '#cfe0ff', '#ffe2c4', '#d6fff8', '#ffd0e8'].map(c => new THREE.Color(c));
  for (let i = 0; i < (tinted ? 2600 : 1800); i++) {
    const th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1), d = 150 + r() * 150;
    pts.push(d * Math.sin(ph) * Math.cos(th), d * Math.cos(ph), d * Math.sin(ph) * Math.sin(th));
    const c = tinted ? tints[Math.floor(r() * tints.length)].clone().multiplyScalar(0.55 + r() * 0.45) : tints[0];
    cols.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ vertexColors: true, size: 0.8, sizeAttenuation: true })));
}
// Space variant: the baked planets are flat discs of colour. Give them real light (a sun from the upper right,
// a deep night side), a little surface relief from their own texture, and a glowing atmosphere shell.
function litPlanets(room, scene){
  const sunDir = new THREE.Vector3(0.85, 0.35, -0.5).normalize();   // from the side, so the planets show a lit half and a night half
  const sun = new THREE.DirectionalLight('#fff1e0', 3.6); sun.position.copy(sunDir).multiplyScalar(100);
  scene.add(sun);
  const amb = new THREE.AmbientLight('#3a3560', 0.12); scene.add(amb);
  for (const [name, glow, ring] of [['Planet', '#ffb07a', false], ['Planet_Ring', null, true]]) {   // the icy moon keeps its original look
    const o = room.getObjectByName(name); if (!o?.material) continue;
    const map = o.material.map;
    o.material = new THREE.MeshStandardMaterial({ map, roughness: ring ? 1 : 0.85, metalness: 0, bumpMap: ring ? null : map, bumpScale: ring ? 0 : 2.5,
      transparent: o.material.transparent, side: o.material.side, depthWrite: o.material.depthWrite, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: ring ? 0.25 : 0.04 });
    if (!glow) continue;
    o.geometry.computeBoundingSphere();
    const atm = new THREE.Mesh(new THREE.SphereGeometry(o.geometry.boundingSphere.radius * 1.07, 64, 48), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
      uniforms: { c: { value: new THREE.Color(glow) }, sun: { value: sunDir } },
      vertexShader: 'varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform vec3 c; uniform vec3 sun; varying vec3 vN; varying vec3 vP; void main(){ vec3 V = normalize(cameraPosition - vP); float rim = pow(1.0 - abs(dot(normalize(vN), V)), 2.2); float lit = 0.25 + 0.75 * smoothstep(-0.3, 0.6, dot(-normalize(vN), -sun)); gl_FragColor = vec4(c * rim * lit * 1.1, 1.0); }'
    }));
    atm.position.copy(o.geometry.boundingSphere.center); o.add(atm);
  }
}
// Space variant: a handful of detailed asteroids drifting in the empty sky above and below the room
// (never between the camera and the room), each slowly tumbling.
function addDebris(scene){
  let sd = 7; const r = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  const h3 = (x, y, z) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return v - Math.floor(v); };
  const noise = (x, y, z) => { const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
    const u = t => t * t * (3 - 2 * t), L = (a, b, t) => a + (b - a) * t; const X = u(fx), Y = u(fy), Z = u(fz);
    return L(L(L(h3(ix,iy,iz), h3(ix+1,iy,iz), X), L(h3(ix,iy+1,iz), h3(ix+1,iy+1,iz), X), Y), L(L(h3(ix,iy,iz+1), h3(ix+1,iy,iz+1), X), L(h3(ix,iy+1,iz+1), h3(ix+1,iy+1,iz+1), X), Y), Z); };
  const rock = seed => {
    const g = new THREE.IcosahedronGeometry(1, 5), p = g.attributes.position, v = new THREE.Vector3(), cols = [];
    const st = new THREE.Vector3(0.8 + r() * 0.5, 0.65 + r() * 0.3, 0.85 + r() * 0.4), base = new THREE.Color().setHSL(0.05 + r() * 0.06, 0.1 + r() * 0.08, 0.16 + r() * 0.06);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      let n = 0, a = 1, f = 1.3; for (let k = 0; k < 5; k++) { n += a * (noise(v.x * f + seed, v.y * f + seed * 2, v.z * f) - 0.5); a *= 0.5; f *= 2.1; }
      // craters: a few soft dents
      let crater = 0; for (let k = 0; k < 4; k++) { const cx = Math.sin(seed * 3 + k * 7.1), cy = Math.cos(seed * 5 + k * 3.3), cz = Math.sin(seed + k * 11.7); const d = v.distanceTo(new THREE.Vector3(cx, cy, cz).normalize()); crater -= Math.max(0, 0.32 - d) * 0.55; }
      const k = 1 + n * 0.55 + crater; v.multiply(st).multiplyScalar(k); p.setXYZ(i, v.x, v.y, v.z);
      const c = base.clone().offsetHSL(0, 0, n * 0.12 + crater * 0.6); cols.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.computeVertexNormals(); return g;
  };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  const key = new THREE.DirectionalLight('#ffe9d6', 2.4); key.position.set(42, 18, -25); scene.add(key);
  const fill = new THREE.HemisphereLight('#8c7cff', '#1d4a52', 0.35); scene.add(fill);
  // [x, y, z, size]: above the room, below it, and a couple far off to the sides
  const spots = [[-4, 9, -6, 0.9], [5, 11, -9, 0.55], [-9, 7.5, 2, 0.4], [2, 13, 3, 0.3],
                 [-15, -10, 3, 1.0], [7, -14, -11, 0.6], [-6, -15, 4, 0.45], [12, -10, -3, 0.35],
                 [-10, 1, 7, 0.55], [-24, 3, -18, 1.6],   // the first sits in the empty space left of the room, well clear of it
                  [20, -2, -26, 1.3], [-30, -22, 6, 1.1],
                 [4.8, 5.1, -7.5, 0.45], [7.5, -3.7, -6.3, 0.5], [-4.7, -5.7, 9.5, 0.5], [4, -6, -8.2, 0.5], [-4.7, -4.5, -6.4, 0.5]];   // the last five fill the gaps Ayush marked in the front, right side and default views
  const rocks = spots.map(([x, y, z, sz], i) => {
    const m = new THREE.Mesh(rock(i * 1.37 + 0.5), mat);
    m.position.set(x, y, z); m.scale.setScalar(sz); m.rotation.set(r() * 6, r() * 6, r() * 6); scene.add(m);
    return { m, y, spin: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.25), ph: r() * 6 };
  });
  // dust: tiny warm and cool specks drifting slowly around the room (spread all round, not in a strip)
  const dp = [], dc = [], col = new THREE.Color(), dv = new THREE.Vector3();
  for (let i = 0; i < 900; i++) {
    dv.set(r() * 2 - 1, (r() * 2 - 1) * 0.8, r() * 2 - 1); if (dv.lengthSq() > 1 || dv.lengthSq() < 0.01) { i--; continue; }
    dv.normalize().multiplyScalar(11 + r() * 44); dp.push(dv.x, dv.y, dv.z);
    col.set(r() < 0.5 ? '#ffcfa8' : '#a8e8ff').multiplyScalar(0.35 + r() * 0.4); dc.push(col.r, col.g, col.b);
  }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3)); dg.setAttribute('color', new THREE.Float32BufferAttribute(dc, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ vertexColors: true, size: 0.09, sizeAttenuation: true, transparent: true, opacity: 0.8, depthWrite: false }));
  // a speck that drifts right past the camera must not blow up into a big square: cap its on-screen size
  dust.material.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n  gl_PointSize = min(gl_PointSize, 3.0);'); };
  scene.add(dust);
  return (t, dt) => { dust.rotation.y = t * 0.008; dust.rotation.x = Math.sin(t * 0.05) * 0.03; for (const k of rocks) { k.m.rotation.x += k.spin.x * dt; k.m.rotation.y += k.spin.y * dt; k.m.rotation.z += k.spin.z * dt; k.m.position.y = k.y + Math.sin(t * 0.3 + k.ph) * 0.25; } };
}
// A faint nebula: soft clouds of violet, teal and a little warm orange (the site's colours) on a sphere far behind everything.
// Kept dim so it never blooms and never competes with the room.
function addNebula(scene){
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec3 vDir;
      float h(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * n(p); p *= 2.03; a *= 0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir);
        float band = exp(-pow(dot(d, normalize(vec3(0.35, 1.0, -0.25))) * 2.6, 2.0));      // a tilted milky band across the sky
        float c1 = smoothstep(0.48, 0.9, fbm(d * 2.2 + 3.0));
        float c2 = smoothstep(0.5, 0.92, fbm(d * 3.1 - 7.0));
        float c3 = smoothstep(0.55, 0.95, fbm(d * 4.0 + 11.0));
        vec3 col = vec3(0.0042, 0.0035, 0.0137);   // the site's night blue (linear)                                                  // the site's night blue
        col += vec3(0.090, 0.022, 0.200) * c1 * (0.55 + 0.45 * band) * 0.55;                      // violet
        col += vec3(0.006, 0.110, 0.130) * c2 * (0.45 + 0.55 * band) * 0.5;                      // teal
        col += vec3(0.250, 0.050, 0.015) * c3 * band * 0.35;                                      // warm dust
        col += vec3(0.020, 0.012, 0.060) * band * 0.4;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(360, 48, 32), m);
  sky.renderOrder = -1; scene.add(sky);
}
