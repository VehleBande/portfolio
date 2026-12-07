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
import { prepareBakedRoom, swapPicture, animateRoomFX, loadRocket, loadEmbeddedGltf } from './room_swap.js';

// object name -> [section to open, hover label]
export const TARGETS = {
  click_about:     ['about',         'About me'],
  click_console:   ['games',         'Game dev projects'],
  click_collage:   ['work:featured', 'My 3D work'],
  click_plushie:   ['commercial',    'My commercial model'],
  click_phone:     ['contact',       'Contact me'],
  click_clipboard: ['contact',       'My CV'],
  click_bookshelf: ['inspires',      'What inspires me'],
  click_window:    ['learning',      'Now learning'],
  click_box:       ['work:start',    'Where it started']
};

const TARGET = new THREE.Vector3(0.1, 1.0, -0.1);
const FINAL = new THREE.Vector3(8.2, 6.8, 7.5);
const START = new THREE.Vector3(30, 24, 28);
// Bloom: these materials are pushed above 1.0 so only they glow (neon, flames, hologram)
const GLOW = { FX_Neon_Flow: 1.3, FX_Thruster_Flame: 2.8, FX_Rocket_Flame: 2.6, Swap_Hologram: 1.12, Rocket_Neon_Rocket: 1.4 };
const BLOOM = { strength: 0.55, radius: 0.4, threshold: 1.0 };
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
function boostGlow(root){ root.traverse(o => { const k = o.isMesh && GLOW[o.material?.name]; if (k && !o.userData.glow) { o.material.color.multiplyScalar(k); o.userData.glow = k; } }); }

export async function startRoom(canvas, opts){
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d0b1f');
  addStars(scene);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 400);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(TARGET);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minAzimuthAngle = 0.2; controls.maxAzimuthAngle = 1.4;
  controls.minPolarAngle = 0.7; controls.maxPolarAngle = 1.4;
  controls.minDistance = 6; controls.maxDistance = 20;

  // load the room (Draco decoder files ship with the site in js/draco/).
  // WebAssembly decoder first; the plain-JS one is a fallback for browsers or hosts that block wasm.
  const loadRoom = async type => {
    const draco = new DRACOLoader().setDecoderPath(new URL('./draco/', import.meta.url).href).setDecoderConfig({ type });
    const loader = new GLTFLoader().setDRACOLoader(draco);
    try { return await loader.loadAsync('assets/room.glb', e => opts.onProgress?.(e.loaded)); }
    catch (err) { opts.onProgress?.(0); return await loadEmbeddedGltf(loader, 'assets/room.gltf.json'); } // preview builds ship the room as embedded glTF
    finally { draco.dispose(); }
  };
  let gltf;
  try { gltf = await loadRoom('wasm'); } catch (err) { console.warn('wasm Draco failed, using JS decoder', err); gltf = await loadRoom('js'); }
  const room = gltf.scene;
  prepareBakedRoom(room);
  boostGlow(room);
  fullerFlames(room.getObjectByName('Thruster_Flames'), ['#5f8cff', '#bcd4ff', '#ffffff']);
  // the collage pictures sit exactly on the wall surface; lift them off it so the wall can't hide them
  for (let i = 1; i <= 5; i++) { const m = room.getObjectByName('Collage_Img_' + i); if (m) m.position.x += 0.012; }
  scene.add(room);
  let rocketMixer = null;
  loadRocket(scene).then(m => { rocketMixer = m; boostGlow(scene); }).catch(err => console.warn('rocket', err));

  // swap in pictures from content/site.json; empty values keep what's baked in
  const sw = opts.swaps || {};
  const jobs = [];
  for (const key of ['rug', 'cv', 'hologram']) if (sw[key]) jobs.push(swapPicture(room, key, sw[key]));
  (sw.collage || []).slice(0, 5).forEach((url, i) => { if (url) jobs.push(swapPicture(room, 'collage_' + (i + 1), url)); });
  (await Promise.allSettled(jobs)).forEach(r => r.status === 'rejected' && console.warn('picture swap failed', r.reason));

  // clickables: each gets its own materials so it can light up on its own
  const clickables = [];
  room.traverse(o => {
    if (!TARGETS[o.name]) return;
    const meshes = [];
    o.traverse(m => { if (m.isMesh && m.material?.color) { m.material = m.material.clone(); m.userData.base = m.material.color.clone(); meshes.push(m); } });
    clickables.push({ obj: o, meshes });
  });
  const holo = room.getObjectByName('Hologram_Screen');
  const beam = room.getObjectByName('Hologram_Beam');
  if (beam) beam.material.transparent = true;

  function resize(){
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); camera.aspect = w / h;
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
    if (e.pointerType === 'touch') return;
    hovered = pick(e);
    canvas.style.cursor = hovered ? 'pointer' : 'grab';
    const r = canvas.getBoundingClientRect();
    opts.onHover(hovered ? TARGETS[hovered.obj.name][1] : null, e.clientX - r.left, e.clientY - r.top);
  });
  canvas.addEventListener('pointerleave', () => { hovered = null; opts.onHover(null); });
  canvas.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
  canvas.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const c = pick(e); if (c) opts.onOpen(TARGETS[c.obj.name][0]);
  });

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
      animateRoomFX(room, t);
      rocketMixer?.update(dt);
      if (beam) beam.material.opacity = 0.75 + 0.2 * Math.sin(t * 2.3);
    }
    // a soft pulse says "click me"; hovering lights it up; the hologram flickers
    for (const c of clickables) {
      const k = c === hovered ? 1.35 : 1 + 0.07 * (0.5 + 0.5 * Math.sin(t * 2.4));
      for (const m of c.meshes) {
        const f = m === holo && !calm ? 0.94 + 0.04 * Math.sin(t * 3.1) + 0.02 * Math.sin(t * 17) : 1;
        m.material.color.copy(m.userData.base).multiplyScalar(k * f);
      }
    }
    controls.update();
    composer.render(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  opts.onReady?.();
  return {
    pause(){ running = false; },
    resume(){ if (!running) { running = true; clock.getDelta(); requestAnimationFrame(frame); } }
  };
}

function addStars(scene){
  let s = 11; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  const pts = [];
  for (let i = 0; i < 1800; i++) {
    const th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1), d = 150 + r() * 150;
    pts.push(d * Math.sin(ph) * Math.cos(th), d * Math.cos(ph), d * Math.sin(ph) * Math.sin(th));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 0.8, sizeAttenuation: true })));
}
