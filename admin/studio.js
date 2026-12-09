// Studio: the portfolio's admin. Everything is edited in this page with live previews,
// then published to GitHub (VehleBande/portfolio, main) in one commit. GitHub Pages redeploys in about a minute.
import { startRoom } from '../js/room.js';

const REPO = 'VehleBande/portfolio', BRANCH = 'main', API = 'https://api.github.com';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'file';

const SECTIONS = [
  ['featured', 'Featured 3D work'], ['commercial', 'Commercial model'], ['games', 'Game dev'],
  ['studies', 'Studies'], ['wip', 'Worlds in progress'], ['start', 'Where it started']
];
const SLOT_DEFAULT = { rug: 'rug.jpg', cv: 'cv.png', hologram: 'hologram.png' };
// collage frames, measured from the room (left/top/width/height in % of the wall area)
const COLLAGE = [
  { l: 0, t: 0, w: 69.77, h: 25.49, name: 'Wide banner' },
  { l: 74.62, t: 0, w: 25.38, h: 61.31, name: 'Tall, right' },
  { l: 0, t: 32.14, w: 24.12, h: 67.86, name: 'Tall, left' },
  { l: 28.02, t: 32.14, w: 41.75, h: 67.86, name: 'Big square' },
  { l: 74.62, t: 67.86, w: 25.38, h: 32.14, name: 'Small' }
];

// frame aspect (width / height) in the room: the wall area is 1.588 m x 0.977 m
COLLAGE.forEach(f => f.a = (f.w * 1.588) / (f.h * 0.977));

const S = {
  token: localStorage.getItem('studio-token') || sessionStorage.getItem('studio-token') || '',
  site: null, projects: null, orig: '',
  files: new Map(),       // path -> { blob, url } waiting to be published
  shown: new Map(),       // path -> blob url for files already published this session (Pages may lag)
  sel: null, tab: 'room', room: null
};

// ---------- small helpers ----------
const toast = (msg, ms = 3200) => { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms); };
const local = p => S.files.get(p)?.url || S.shown.get(p);
const src = p => !p ? '' : /^(blob:|data:|https?:)/.test(p) ? p : local(p) || '../' + p;   // for <img> in this page
const roomSrc = p => local(p) || p;                                                       // room.js resolves site paths itself
const snapshot = () => JSON.stringify([S.site, S.projects]);
function changed(){
  const n = S.files.size + (snapshot() !== S.orig ? 1 : 0);
  const b = $('#publish');
  b.disabled = !n; b.textContent = n ? 'Publish changes' : 'No changes';
  $('#discard').hidden = !n;
}
addEventListener('beforeunload', e => { if (!$('#publish').disabled) { e.preventDefault(); e.returnValue = ''; } });

// ---------- GitHub ----------
async function gh(path, opts = {}){
  const r = await fetch(API + path, { cache: 'no-store', ...opts, headers: { Authorization: 'Bearer ' + S.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`GitHub said ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return r.status === 204 ? null : r.json();
}
async function readContent(path){
  if (S.token) {
    try {
      const r = await fetch(`${API}/repos/${REPO}/contents/${path}?ref=${BRANCH}`, { headers: { Authorization: 'Bearer ' + S.token, Accept: 'application/vnd.github.raw+json' }, cache: 'no-store' });
      if (r.ok) return r.json();
    } catch {}
  }
  return (await fetch('../' + path, { cache: 'no-store' })).json();
}
const b64 = blob => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1]); f.onerror = rej; f.readAsDataURL(blob); });

async function publish(){
  if (!S.token) return openSignin(true);
  const b = $('#publish'); b.disabled = true; b.textContent = 'Publishing…';
  try {
    const out = new Map(S.files);
    const json = o => ({ blob: new Blob([JSON.stringify(o, null, 2) + '\n'], { type: 'application/json' }) });
    out.set('content/site.json', json(S.site));
    out.set('content/projects.json', json({ projects: S.projects }));
    const tree = [];
    for (const [path, f] of out) {
      const blob = await gh(`/repos/${REPO}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: await b64(f.blob), encoding: 'base64' }) });
      tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    // Read the branch head fresh (never from cache) right before committing. If the site moved on in the
    // meantime (someone else pushed), build the commit again on top of the new head; nothing is overwritten.
    for (let attempt = 1; ; attempt++) {
      const ref = await gh(`/repos/${REPO}/git/ref/heads/${BRANCH}`);
      const head = await gh(`/repos/${REPO}/git/commits/${ref.object.sha}`);
      const t = await gh(`/repos/${REPO}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: head.tree.sha, tree }) });
      const c = await gh(`/repos/${REPO}/git/commits`, { method: 'POST', body: JSON.stringify({ message: 'Update portfolio from Studio', tree: t.sha, parents: [head.sha] }) });
      try { await gh(`/repos/${REPO}/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha }) }); break; }
      catch (e) { if (attempt >= 4 || !/ 422/.test(e.message)) throw e; await new Promise(r => setTimeout(r, 800 * attempt)); }
    }
    for (const [p, f] of S.files) S.shown.set(p, f.url);
    S.files.clear(); S.orig = snapshot();
    toast('Published! The live site updates in about a minute.', 5000);
  } catch (e) {
    toast('Could not publish. ' + e.message, 8000);
  }
  changed();
}

// ---------- sign in ----------
function openSignin(thenPublish){
  $('#signinErr').hidden = true; $('#token').value = '';
  $('#signin').showModal(); $('#signin').dataset.then = thenPublish ? '1' : '';
}
$('#signinForm').addEventListener('submit', async e => {
  e.preventDefault();
  const tok = $('#token').value.trim(); if (!tok) return;
  S.token = tok;
  try {
    const repo = await gh(`/repos/${REPO}`);
    if (repo.permissions && !repo.permissions.push) throw new Error('This token can read the repo but not write to it.');
    (($('#remember').checked) ? localStorage : sessionStorage).setItem('studio-token', tok);
    $('#signin').close(); setWho();
    if ($('#signin').dataset.then) publish();
  } catch (err) {
    S.token = ''; $('#signinErr').textContent = err.message; $('#signinErr').hidden = false;
  }
});
$('#signinLater').onclick = () => $('#signin').close();
function setWho(){
  $('#who').innerHTML = S.token ? `signed in · <a href="#" id="signout">sign out</a>` : `<a href="#" id="signinLink">sign in to publish</a>`;
  $('#signout')?.addEventListener('click', e => { e.preventDefault(); localStorage.removeItem('studio-token'); sessionStorage.removeItem('studio-token'); S.token = ''; setWho(); });
  $('#signinLink')?.addEventListener('click', e => { e.preventDefault(); openSignin(); });
}

// ---------- uploads ----------
async function prepareImage(file, { keepPng = false } = {}){
  const bmp = await createImageBitmap(file);
  const max = 2048, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const png = keepPng && file.type === 'image/png';
  if (k === 1 && file.size < 1.5e6 && (/image\/(jpeg|webp)/.test(file.type) || png)) return { blob: file, ext: file.type.split('/')[1].replace('jpeg', 'jpg') };
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const x = c.getContext('2d');
  if (!png) {   // renders with a transparent background would turn black as JPEG: put them on a soft studio backdrop
    const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, '#4a5a8c'); g.addColorStop(1, '#1f2645');
    x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
  }
  x.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.88));
  return { blob, ext: png ? 'png' : 'jpg' };
}
async function addUpload(file, opts){
  const isVideo = file.type.startsWith('video/');
  if (isVideo && file.size > 50e6) { toast('That video is over 50 MB. Please export a smaller mp4 first.', 6000); return null; }
  const { blob, ext } = isVideo ? { blob: file, ext: 'mp4' } : await prepareImage(file, opts);
  const base = slug(file.name.replace(/\.[^.]+$/, ''));
  let path = `images/${base}.${ext}`, i = 2;
  const all = new Set([...S.files.keys(), ...allImages()]);
  while (all.has(path)) path = `images/${base}-${i++}.${ext}`;
  S.files.set(path, { blob, url: URL.createObjectURL(blob) });
  changed();
  return path;
}
function allImages(){
  const set = new Set();
  for (const p of S.projects) { if (p.cover) set.add(p.cover); (p.images || []).forEach(i => set.add(i)); (p.journey || []).forEach(j => j.image && set.add(j.image)); }
  (S.site.room?.collage || []).forEach(i => i && set.add(i));
  for (const k of ['rug', 'cv', 'hologram']) if (S.site.room?.[k]) set.add(S.site.room[k]);
  for (const k of S.files.keys()) if (!k.endsWith('.mp4')) set.add(k);
  return [...set].filter(p => !/\.mp4$|\.pdf$/.test(p));
}
function dropZone(el, onFiles){
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('over'); if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]); });
}

// ---------- picture picker ----------
let pickCb = null, pickOpts = {};
function openPicker(title, cb, opts = {}){
  pickCb = cb; pickOpts = opts;
  $('#pickTitle').textContent = title;
  $('#pickReset').hidden = !opts.canReset;
  $('#pickGrid').innerHTML = allImages().map(p => `<button data-p="${esc(p)}" title="${esc(p)}" style="background-image:url('${esc(src(p))}')"></button>`).join('');
  $('#picker').showModal();
}
$('#pickGrid').addEventListener('click', e => { const b = e.target.closest('button[data-p]'); if (b) { $('#picker').close(); pickCb?.(b.dataset.p); } });
$('#pickClose').onclick = () => $('#picker').close();
$('#pickReset').onclick = () => { $('#picker').close(); pickCb?.(''); };
async function pickFiles(files){ const p = await addUpload(files[0], pickOpts); if (p) { $('#picker').close(); pickCb?.(p); } }
$('#pickFile').addEventListener('change', e => { if (e.target.files.length) pickFiles([...e.target.files]); e.target.value = ''; });
dropZone($('#pickDrop'), pickFiles);

// ---------- tabs ----------
$$('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
function showTab(t){
  S.tab = t;
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $$('.tab').forEach(s => s.hidden = s.id !== 'tab-' + t);
  if (S.room) (t === 'room' ? S.room.resume() : S.room.pause());
  if (t === 'projects') renderProjects();
  if (t === 'about') renderAbout();
}

// ---------- ROOM TAB ----------
function room(){ return S.site.room || (S.site.room = { rug: '', cv: '', hologram: '', collage: [] }); }
// image sizes, needed to lay pictures out like the room's cover-fit
const dims = new Map();
function imgSize(url){
  if (dims.has(url)) return dims.get(url);
  const p = new Promise(res => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res([1, 1]); im.src = url; });
  dims.set(url, p); return p;
}
// CSS background size/position that matches room_swap's coverFit with a crop {x, y, z}
function fitCss(el, ia, a, c){
  const z = Math.max(1, c?.z || 1);
  const [bw, bh] = ia > a ? [ia / a * 100 * z, 100 * z] : [100 * z, a / ia * 100 * z];
  el.style.backgroundSize = `${bw}% ${bh}%`;
  el.style.backgroundPosition = `${(c?.x ?? 0.5) * 100}% ${(c?.y ?? 0.5) * 100}%`;
}
const crops = () => { const r = room(); r.collageCrop ||= []; while (r.collageCrop.length < 5) r.collageCrop.push(null); return r.collageCrop; };
const frameUrl = i => { const p = room().collage?.[i]; return p ? src(p) : `../assets/swap/collage_${i + 1}.png`; };
let selFrame = -1;
function renderRoomPanel(){
  const r = room(), col = r.collage || [], pub = published();
  $('#collage').innerHTML = COLLAGE.map((f, i) => {
    const p = col[i], url = frameUrl(i);
    const ch = (p || '') !== (pub.collage?.[i] || '') || JSON.stringify(crops()[i] || null) !== JSON.stringify(pub.collageCrop?.[i] || null);
    return `<button class="frame${ch ? ' changed' : ''}${i === selFrame ? ' sel' : ''}" data-i="${i}" style="left:${f.l}%;top:${f.t}%;width:${f.w}%;height:${f.h}%;background-image:url('${esc(url)}')" aria-label="Frame ${i + 1}: ${f.name}"><span>${i + 1} · ${f.name}</span></button>`;
  }).join('');
  $$('#collage .frame').forEach(async el => { const i = +el.dataset.i, [w, h] = await imgSize(frameUrl(i)); fitCss(el, w / h, COLLAGE[i].a, crops()[i]); });
  $$('#collage .frame').forEach(el => dropZone(el, async files => { const p = await addUpload(files[0]); if (p) setCollage(+el.dataset.i, p); }));
  $$('.single[data-slot]').forEach(el => {
    const k = el.dataset.slot, p = r[k];
    el.style.backgroundImage = `url('${p ? src(p) : '../assets/swap/' + SLOT_DEFAULT[k]}')`;
    el.classList.toggle('changed', (p || '') !== (pub[k] || ''));
    el.innerHTML = '<span>Change picture</span>';
    el.setAttribute('role', 'button'); el.tabIndex = 0;
  });
  renderFrameEd();
}
// ---- the frame editor: one frame, big; drag to move the picture, scroll or slide to zoom ----
async function renderFrameEd(){
  const ed = $('#frameEd');
  if (selFrame < 0) { ed.hidden = true; return; }
  ed.hidden = false;
  const f = COLLAGE[selFrame], box = $('#feBox'), url = frameUrl(selFrame), c = crops()[selFrame];
  $('#feTitle').textContent = `Frame ${selFrame + 1} · ${f.name}`;
  $('#feReset').hidden = !room().collage?.[selFrame];
  box.style.aspectRatio = String(f.a);
  box.style.width = f.a >= 1.4 ? '100%' : Math.round(300 * f.a) + 'px';
  box.style.backgroundImage = `url('${url}')`;
  const [w, h] = await imgSize(url);
  box.dataset.ia = w / h;
  fitCss(box, w / h, f.a, c);
  $('#feZoom').value = c?.z || 1;
}
function setCrop(c){
  crops()[selFrame] = c;
  const f = COLLAGE[selFrame], box = $('#feBox'), ia = +box.dataset.ia || 1;
  fitCss(box, ia, f.a, c);
  const fr = $(`#collage .frame[data-i="${selFrame}"]`); if (fr) fitCss(fr, ia, f.a, c);
  S.room?.crop('collage_' + (selFrame + 1), c);
  changed();
}
{
  const box = $('#feBox'); let drag = null;
  box.addEventListener('pointerdown', e => { box.setPointerCapture(e.pointerId); const c = crops()[selFrame] || {}; drag = { x: e.clientX, y: e.clientY, cx: c.x ?? 0.5, cy: c.y ?? 0.5 }; });
  box.addEventListener('pointermove', e => {
    if (!drag) return;
    const f = COLLAGE[selFrame], ia = +box.dataset.ia || 1, c = crops()[selFrame] || {}, z = Math.max(1, c.z || 1);
    const W = box.clientWidth, H = box.clientHeight;
    const [bw, bh] = ia > f.a ? [ia / f.a * W * z, H * z] : [W * z, f.a / ia * H * z];
    const ox = bw - W, oy = bh - H, clamp = v => Math.min(1, Math.max(0, v));
    setCrop({ x: ox > 0 ? clamp(drag.cx - (e.clientX - drag.x) / ox) : 0.5, y: oy > 0 ? clamp(drag.cy - (e.clientY - drag.y) / oy) : 0.5, z });
  });
  const end = () => { if (drag) { drag = null; renderRoomPanel(); } };
  box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
  box.addEventListener('wheel', e => { e.preventDefault(); const c = crops()[selFrame] || {}; const z = Math.min(3, Math.max(1, (c.z || 1) * (e.deltaY < 0 ? 1.06 : 1 / 1.06))); setCrop({ x: c.x ?? 0.5, y: c.y ?? 0.5, z }); $('#feZoom').value = z; }, { passive: false });
  $('#feZoom').addEventListener('input', e => { const c = crops()[selFrame] || {}; setCrop({ x: c.x ?? 0.5, y: c.y ?? 0.5, z: +e.target.value }); });
  $('#feZoom').addEventListener('change', () => renderRoomPanel());
  $('#feCenter').onclick = () => { setCrop(null); renderRoomPanel(); };
  $('#feChange').onclick = () => openPicker(`Frame ${selFrame + 1}: ${COLLAGE[selFrame].name}`, p => setCollage(selFrame, p), { canReset: true });
  $('#feReset').onclick = () => setCollage(selFrame, '');
  dropZone(box, async files => { const p = await addUpload(files[0]); if (p) setCollage(selFrame, p); });
}
$('#collage').addEventListener('click', e => {
  const f = e.target.closest('.frame'); if (!f) return;
  selFrame = +f.dataset.i; renderRoomPanel();
  $('#frameEd').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
$$('.single[data-slot]').forEach(el => {
  const go = () => { const k = el.dataset.slot; openPicker(el.closest('.slotcard').querySelector('h3').textContent, p => setSlot(k, p), { canReset: true, keepPng: k !== 'rug' }); };
  el.onclick = go; el.onkeydown = e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), go());
});
function setCollage(i, p){
  const r = room(); r.collage = r.collage || [];
  while (r.collage.length < 5) r.collage.push('');
  r.collage[i] = p; crops()[i] = null;            // a new picture starts centred
  selFrame = i;
  if (r.collage.every(x => !x)) r.collage = [];
  renderRoomPanel(); changed();
  S.room?.swap('collage_' + (i + 1), p ? roomSrc(p) : '');
}
function setSlot(k, p){
  room()[k] = p; renderRoomPanel(); changed();
  S.room?.swap(k, p ? roomSrc(p) : '');
}
$$('[data-look]').forEach(b => b.onclick = () => {
  if (!S.room) return;
  S.room.focusName(b.dataset.look); $('#backToRoom').hidden = false;
  $('#stageHint').textContent = 'Drag to look around it';
});
$('#backToRoom').onclick = () => { S.room?.unfocusAll(); $('#backToRoom').hidden = true; $('#stageHint').textContent = 'Drag to look around · click a picture in the room to jump to it'; };
const SECTION_CARD = { 'work:featured': 'card-collage', about: 'card-hologram', contact: 'card-cv' };
async function bootRoom(){
  try {
    const r = room();
    S.room = await startRoom($('#roomCanvas'), {
      onOpen: sec => { const id = SECTION_CARD[sec]; if (!id) return; const c = document.getElementById(id); c.scrollIntoView({ behavior: 'smooth', block: 'center' }); c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1200); },
      onHover: () => {}, onReady: () => {}, canFocus: () => false, sidebarWidth: () => 0,
      onProgress: n => { $('#stageHint').textContent = n ? `Loading the room… ${(n / 1048576).toFixed(1)} MB` : 'Loading the room…'; },
      swaps: { ...r, rug: r.rug && roomSrc(r.rug), cv: r.cv && roomSrc(r.cv), hologram: r.hologram && roomSrc(r.hologram), collage: (r.collage || []).map(p => p && roomSrc(p)), collageCrop: r.collageCrop }
    });
    $('#stageHint').textContent = 'Drag to look around · click a picture in the room to jump to it';
    if (S.tab !== 'room') S.room.pause();
  } catch (e) {
    console.error(e); $('#stageHint').textContent = 'The 3D preview could not load here, but you can still edit and publish.';
  }
}

// ---------- PROJECTS TAB ----------
function renderProjects(){
  if (!S.sel || !S.projects.find(p => p.id === S.sel)) S.sel = S.projects[0]?.id;
  renderList(); renderEditor(); renderPreview();
}
function renderList(){
  $('#projList').innerHTML = SECTIONS.map(([k, label]) => {
    const items = S.projects.filter(p => p.section === k);
    if (!items.length) return '';
    return `<div class="group"><h4>${esc(label)}</h4>${items.map(p => `<button class="item${p.id === S.sel ? ' on' : ''}" data-id="${esc(p.id)}"><i style="${thumb(p)}"></i><b>${esc(p.title || 'Untitled')}</b></button>`).join('')}</div>`;
  }).join('');
}
$('#projList').addEventListener('click', e => { const b = e.target.closest('.item'); if (b) { S.sel = b.dataset.id; renderProjects(); } });
$('#addProject').onclick = () => {
  let n = 1; while (S.projects.find(p => p.id === 'new-project-' + n)) n++;
  const p = { id: 'new-project-' + n, title: 'New project', section: 'featured', cover: '', images: [], summary: '', story: '', tools: [] };
  S.projects.unshift(p); S.sel = p.id; renderProjects(); changed();
  $('#projEditor [data-k=title]')?.select();
};
const cur = () => S.projects.find(p => p.id === S.sel);
// games have no cover; the site paints them with a colour band, so show the same here
const thumb = p => p.cover ? `background-image:url('${esc(src(p.cover))}')` : `background-image:linear-gradient(120deg,#ff9a3c,#6b5cff)`;

function renderEditor(){
  const p = cur(), ed = $('#projEditor');
  if (!p) { ed.innerHTML = '<p class="empty">No projects yet. Press “New project”.</p>'; return; }
  ed.innerHTML = `
    <div class="ed-head"><h2>${esc(p.title || 'Untitled')}</h2>
      <button class="pill" data-act="up" title="Show earlier in its section">↑ Earlier</button>
      <button class="pill" data-act="down" title="Show later in its section">↓ Later</button>
      <button class="pill danger" data-act="delete">Delete</button></div>
    <label class="field"><span>Title</span><input data-k="title" value="${esc(p.title)}"></label>
    <div class="field"><span>Where it shows on the site</span><div class="sections">${SECTIONS.map(([k, l]) => `<button data-sec="${k}" class="${p.section === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <label class="field"><span>One-line summary</span><input data-k="summary" value="${esc(p.summary)}" placeholder="Shown under the title on the card"></label>
    <label class="field"><span>The story behind it</span><textarea data-k="story" placeholder="What you made, what you learned">${esc(p.story)}</textarea></label>
    <div class="field"><span>Pictures</span><small style="margin:0 0 8px">The first one with the orange outline is the cover. Drop pictures on the + tile to add them.</small><div class="gallery" id="gallery"></div></div>
    <div class="field"><span>The journey ${p.section === 'games' ? '(shown when someone opens this game)' : '(optional)'}</span><small style="margin:0 0 8px">Steps of how you built it: what you did, what broke, what you learned. Each step can have a picture or a short clip. ${p.section === 'games' ? 'With no steps the site shows “Content not uploaded yet”.' : ''}</small><div id="journey"></div><button class="addrow" data-act="addstep">+ Add a step</button></div>
    <div class="field"><span>Video (mp4, optional)</span><div class="filebox">${p.video ? `<code>${esc(p.video)}</code><button class="mini" data-act="novideo">Remove</button>` : '<span class="note" style="margin:0">No video</span>'}<label class="pill" style="cursor:pointer">${p.video ? 'Replace' : 'Add video'}<input type="file" accept="video/mp4" hidden id="videoFile"></label></div></div>
    <div class="field"><span>Tools and skills</span><div class="chips" id="toolChips"></div><small>Press Enter after each one.</small></div>
    <div class="field"><span>Big numbers (optional)</span><div class="rows" id="stats"></div><button class="addrow" data-act="addstat">+ Add a number</button></div>
    <label class="field"><span>Credit or note (optional)</span><input data-k="credit" value="${esc(p.credit)}"></label>`;
  renderGallery(); renderJourney(); chips($('#toolChips'), p.tools || (p.tools = []), refreshSide); renderStats();
}
function renderGallery(){
  const p = cur(), imgs = p.images || (p.images = []);
  if (p.cover && !imgs.includes(p.cover)) imgs.unshift(p.cover);
  $('#gallery').innerHTML = imgs.map((im, i) => `<div class="gimg${im === p.cover ? ' cover' : ''}" style="background-image:url('${esc(src(im))}')">${im === p.cover ? '<span class="tag">Cover</span>' : ''}
      <div class="bar">${im !== p.cover ? `<button data-g="cover" data-i="${i}">★ Cover</button>` : '<span></span>'}<span>${i > 0 ? `<button data-g="left" data-i="${i}" aria-label="Move left">←</button>` : ''}<button data-g="del" data-i="${i}" aria-label="Remove">✕</button></span></div></div>`).join('')
    + `<label class="gadd" id="gadd">+ Add pictures<input type="file" accept="image/*" multiple hidden id="gfile"></label>`;
  const add = async files => { for (const f of files) { const path = await addUpload(f); if (path) { imgs.push(path); if (!p.cover) p.cover = path; } } renderGallery(); refreshSide(); };
  $('#gfile').onchange = e => add([...e.target.files]);
  dropZone($('#gadd'), add);
}
$('#projEditor').addEventListener('click', async e => {
  const p = cur(); if (!p) return;
  const g = e.target.closest('[data-g]');
  if (g) {
    const i = +g.dataset.i, imgs = p.images;
    if (g.dataset.g === 'cover') p.cover = imgs[i];
    if (g.dataset.g === 'left') [imgs[i - 1], imgs[i]] = [imgs[i], imgs[i - 1]];
    if (g.dataset.g === 'del') { const [gone] = imgs.splice(i, 1); if (gone === p.cover) p.cover = imgs[0] || ''; }
    renderGallery(); refreshSide(); return;
  }
  const sec = e.target.closest('[data-sec]');
  if (sec) { p.section = sec.dataset.sec; $$('.sections button').forEach(b => b.classList.toggle('on', b === sec)); refreshSide(); return; }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'delete' && confirm(`Delete “${p.title}”? It disappears from the site when you publish.`)) {
    S.projects = S.projects.filter(x => x !== p); S.sel = null; renderProjects(); changed();
  }
  if (act === 'up' || act === 'down') {
    const same = S.projects.filter(x => x.section === p.section), k = same.indexOf(p), other = same[act === 'up' ? k - 1 : k + 1];
    if (other) { const a = S.projects.indexOf(p), b = S.projects.indexOf(other); [S.projects[a], S.projects[b]] = [other, p]; renderList(); changed(); }
  }
  if (act === 'novideo') { delete p.video; renderEditor(); refreshSide(); }
  if (act === 'addstep') { (p.journey || (p.journey = [])).push({ title: '', text: '' }); renderJourney(); refreshSide(); $('#journey .step:last-child input')?.focus(); }
  if (act === 'addstat') { (p.stats || (p.stats = [])).push({ value: '', label: '' }); renderStats(); }
});
$('#projEditor').addEventListener('input', e => {
  const p = cur(), k = e.target.dataset.k; if (!p || !k) return;
  p[k] = e.target.value;
  if (k === 'title') {
    $('#projEditor h2').textContent = p.title || 'Untitled';
    if (/^new-project-\d+$/.test(p.id) || p._fresh) {   // new projects take their id from the title
      p._fresh = true; let id = slug(p.title), n = 2; while (S.projects.some(x => x !== p && x.id === id)) id = slug(p.title) + '-' + n++;
      S.sel = p.id = id;
    }
  }
  refreshSide();
});
$('#projEditor').addEventListener('change', async e => {
  if (e.target.id !== 'videoFile' || !e.target.files.length) return;
  const path = await addUpload(e.target.files[0]); if (path) { cur().video = path; renderEditor(); refreshSide(); }
});
function renderJourney(){
  const p = cur(), js = p.journey || (p.journey = []), el = $('#journey');
  el.innerHTML = js.map((j, i) => `<div class="step" data-j="${i}"><span class="sn">${i + 1}</span>
    <div class="sbody"><input data-jk="title" value="${esc(j.title)}" placeholder="Step title, e.g. Got the rocket to fly">
      <textarea data-jk="text" placeholder="What happened in this step">${esc(j.text)}</textarea>
      <div class="smedia">${j.video ? `<code>${esc(j.video)}</code>` : j.image ? `<i style="background-image:url('${esc(src(j.image))}')"></i>` : ''}
        <label class="pill" style="cursor:pointer">${j.image || j.video ? 'Replace picture or clip' : '+ Picture or clip'}<input type="file" accept="image/*,video/mp4" hidden data-jfile="${i}"></label>
        ${j.image || j.video ? `<button class="mini" data-jx="media">Remove media</button>` : ''}</div></div>
    <div class="sctl">${i ? '<button class="mini" data-jx="up" aria-label="Move up">↑</button>' : ''}<button class="mini" data-jx="del" aria-label="Delete step">✕</button></div></div>`).join('');
  el.oninput = e => { e.stopPropagation(); const st = e.target.closest('.step'), k = e.target.dataset.jk; if (!st || !k) return; js[+st.dataset.j][k] = e.target.value; refreshSide(); };
  el.onclick = e => {
    const x = e.target.dataset.jx; if (!x) return; e.stopPropagation();
    const i = +e.target.closest('.step').dataset.j;
    if (x === 'del') js.splice(i, 1);
    if (x === 'up') [js[i - 1], js[i]] = [js[i], js[i - 1]];
    if (x === 'media') { delete js[i].image; delete js[i].video; }
    renderJourney(); refreshSide();
  };
  el.onchange = async e => {
    const i = e.target.dataset.jfile; if (i == null || !e.target.files.length) return; e.stopPropagation();
    const f = e.target.files[0], path = await addUpload(f); if (!path) return;
    delete js[i].image; delete js[i].video; js[i][f.type.startsWith('video/') ? 'video' : 'image'] = path;
    renderJourney(); refreshSide();
  };
}
function renderStats(){
  const p = cur(), st = p.stats || [];
  $('#stats').innerHTML = st.map((s, i) => `<div class="row"><input data-s="value" data-i="${i}" value="${esc(s.value)}" placeholder="~20"><input data-s="label" data-i="${i}" value="${esc(s.label)}" placeholder="sales"><button class="mini" data-sdel="${i}" aria-label="Remove">✕</button></div>`).join('');
  $('#stats').oninput = e => { const i = e.target.dataset.i; if (i == null) return; st[i][e.target.dataset.s] = e.target.value; refreshSide(); };
  $('#stats').onclick = e => { const d = e.target.dataset.sdel; if (d == null) return; st.splice(+d, 1); if (!st.length) delete p.stats; renderStats(); refreshSide(); };
}
function chips(el, arr, onChange){
  const draw = () => {
    el.innerHTML = arr.map((t, i) => `<span class="chip">${esc(t)}<button data-c="${i}" aria-label="Remove ${esc(t)}">✕</button></span>`).join('') + '<input placeholder="Add…">';
    const inp = el.querySelector('input');
    inp.onkeydown = e => {
      if ((e.key === 'Enter' || e.key === ',') && inp.value.trim()) { e.preventDefault(); arr.push(inp.value.trim()); draw(); onChange(); el.querySelector('input').focus(); }
      if (e.key === 'Backspace' && !inp.value && arr.length) { arr.pop(); draw(); onChange(); el.querySelector('input').focus(); }
    };
  };
  el.onclick = e => { const c = e.target.dataset.c; if (c != null) { arr.splice(+c, 1); draw(); onChange(); } };
  draw();
}
function refreshSide(){ if (S.tab === 'projects') { renderList(); renderPreview(); } else renderAboutPreview(); changed(); }
function renderPreview(){
  const p = cur(), pv = $('#projPreview');
  if (!p) { pv.innerHTML = ''; return; }
  const sec = SECTIONS.find(s => s[0] === p.section)?.[1] || '';
  pv.innerHTML = `<h5>Card on the site</h5>
    <div class="card"><div class="img" style="${thumb(p)}"></div><div class="txt"><h3>${esc(p.title)}</h3><p>${esc(p.summary)}</p></div></div>
    <h5 style="margin-top:22px">When someone opens it</h5>
    <div class="detail"><span class="tag">${esc(sec)}</span><h3>${esc(p.title)}</h3>
      ${p.stats?.length ? `<div class="stats">${p.stats.map(s => `<div><b>${esc(s.value)}</b><span>${esc(s.label)}</span></div>`).join('')}</div>` : ''}
      <p>${esc(p.story || p.summary)}</p>
      ${p.tools?.length ? `<div class="tools">${p.tools.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
      ${p.credit ? `<p style="font-size:12.5px">${esc(p.credit)}</p>` : ''}
      ${p.images?.length ? `<div class="thumbs">${p.images.map(i => `<i style="background-image:url('${esc(src(i))}')"></i>`).join('')}</div>` : ''}
      ${p.video ? `<p style="font-size:12.5px;margin-top:8px">▶ has a video</p>` : ''}
      ${p.journey?.length ? `<h4 style="margin:16px 0 8px;font-family:Doto,monospace">The journey</h4><ol class="journey">${p.journey.map((j, i) => `<li><span class="j-n">${i + 1}</span><div><b>${esc(j.title)}</b><p>${esc(j.text)}</p>${j.image ? `<img src="${esc(src(j.image))}" alt="">` : j.video ? '<p>▶ clip</p>' : ''}</div></li>`).join('')}</ol>`
        : p.section === 'games' ? '<div class="j-empty"><b>Content not uploaded yet</b><span>Shown until you add journey steps.</span></div>' : ''}</div>`;
}

// ---------- ABOUT TAB ----------
function renderAbout(){
  const s = S.site;
  s.about ||= []; s.skills ||= []; s.learning ||= []; s.links ||= []; s.inspirations ||= { games: [], stories: [], films: [] };
  $('#aboutEditor').innerHTML = `
    <div class="ed-head"><h2>About me</h2></div>
    <div class="box"><h3>Who you are</h3>
      <div class="split"><label class="field"><span>Name shown on the site</span><input data-a="name" value="${esc(s.name)}"></label>
      <label class="field"><span>Handle</span><input data-a="handle" value="${esc(s.handle)}"><small>Shown on the hologram and in the top bar.</small></label></div>
      <label class="field"><span>Role</span><input data-a="role" value="${esc(s.role)}"></label>
      <label class="field"><span>Intro line</span><textarea data-a="intro">${esc(s.intro)}</textarea></label></div>
    <div class="box"><h3>Hologram card</h3>
      <div class="split"><label class="field"><span>LVL</span><input data-a="level" value="${esc(s.level)}"></label>
      <label class="field"><span>Class</span><input data-a="class" value="${esc(s.class)}"></label></div>
      <div class="field"><span>Skill bars</span><small style="margin:0 0 8px">Name, the text shown at the end, and how full the bar is.</small><div class="rows skills" id="skills"></div><button class="addrow" id="addSkill">+ Add a skill</button></div></div>
    <div class="box"><h3>About paragraphs</h3><div class="rows one" id="paras"></div><button class="addrow" id="addPara">+ Add a paragraph</button>
      <label class="field" style="margin-top:12px"><span>Mentoring note</span><textarea data-a="mentoring">${esc(s.mentoring)}</textarea></label></div>
    <div class="box"><h3>Now learning</h3><div class="rows" id="learning"></div><button class="addrow" id="addLearn">+ Add one</button></div>
    <div class="box"><h3>What inspires me</h3>
      <div class="field"><span>Games</span><div class="chips" id="inGames"></div></div>
      <div class="field"><span>Stories</span><div class="chips" id="inStories"></div></div>
      <div class="field"><span>Films and shows</span><div class="chips" id="inFilms"></div></div></div>
    <div class="box"><h3>Contact and CV</h3>
      <label class="field"><span>Email</span><input type="email" data-a="email" value="${esc(s.email)}"></label>
      <div class="field"><span>CV (PDF shown in the My CV panel)</span><div class="filebox">${s.cv ? `<code>${esc(s.cv)}</code><button class="mini" id="noCv">Remove</button>` : '<span class="note" style="margin:0">No CV yet</span>'}<label class="pill" style="cursor:pointer">${s.cv ? 'Replace' : 'Upload PDF'}<input type="file" accept="application/pdf" hidden id="cvFile"></label></div>
        <small>Your real name lives only in the CV. The picture of the CV on the desk is in the Room tab.</small></div>
      <div class="field"><span>Links</span><div class="rows" id="links"></div><button class="addrow" id="addLink">+ Add a link</button></div></div>`;
  const ed = $('#aboutEditor');
  ed.oninput = e => { const k = e.target.dataset.a; if (k) { s[k] = e.target.value; refreshSide(); } };
  rows('#skills', s.skills, [['name', 'Skill'], ['level', 'Text, e.g. 60'], ['value', '', 'range']], () => ({ name: '', level: '', value: 30 }), '#addSkill');
  rows('#paras', s.about, [[null, 'Paragraph', 'textarea']], () => '', '#addPara');
  rows('#learning', s.learning, [['what', 'What'], ['note', 'Note']], () => ({ what: '', note: '' }), '#addLearn');
  rows('#links', s.links, [['label', 'Label, e.g. ArtStation'], ['url', 'https://…']], () => ({ label: '', url: '' }), '#addLink');
  chips($('#inGames'), s.inspirations.games ||= [], refreshSide);
  chips($('#inStories'), s.inspirations.stories ||= [], refreshSide);
  chips($('#inFilms'), s.inspirations.films ||= [], refreshSide);
  $('#cvFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const path = 'images/cv.pdf'; S.files.set(path, { blob: f, url: URL.createObjectURL(f) }); s.cv = path; renderAbout(); refreshSide();
  };
  $('#noCv')?.addEventListener('click', () => { s.cv = ''; renderAbout(); refreshSide(); });
  renderAboutPreview();
}
// a list of rows; cols are [key, placeholder, type]; a null key means the row is the value itself
function rows(sel, arr, cols, make, addSel){
  const el = $(sel);
  const draw = () => {
    el.innerHTML = arr.map((item, i) => `<div class="row">${cols.map(([k, ph, type]) => {
      const v = k ? item[k] : item;
      if (type === 'range') return `<input type="range" min="0" max="100" step="10" data-r="${i}" data-k="${k}" value="${esc(v ?? 0)}" aria-label="Bar fill">`;
      if (type === 'textarea') return `<textarea data-r="${i}" data-k="" placeholder="${esc(ph)}">${esc(v)}</textarea>`;
      return `<input data-r="${i}" data-k="${k || ''}" value="${esc(v)}" placeholder="${esc(ph)}">`;
    }).join('')}<button class="mini" data-del="${i}" aria-label="Remove">✕</button></div>`).join('');
  };
  el.oninput = e => {
    e.stopPropagation();
    const i = e.target.dataset.r, k = e.target.dataset.k; if (i == null) return;
    const v = e.target.type === 'range' ? +e.target.value : e.target.value;
    if (k) arr[i][k] = v; else arr[i] = v;
    refreshSide();
  };
  el.onclick = e => { const d = e.target.dataset.del; if (d != null) { arr.splice(+d, 1); draw(); refreshSide(); } };
  $(addSel).onclick = () => { arr.push(make()); draw(); refreshSide(); el.querySelector('.row:last-child input, .row:last-child textarea')?.focus(); };
  draw();
}
function renderAboutPreview(){
  const s = S.site; if (!s || S.tab !== 'about') return;
  const ini = s.initials || String(s.handle || s.name || '').split(/[_\s]+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  $('#aboutPreview').innerHTML = `<h5>Hologram on the site</h5>
    <div class="holo"><div class="pc"><div class="av">${esc(ini)}</div><div><div class="nm">${esc(s.handle)}</div><div class="cl">LVL ${esc(s.level)} · CLASS ${esc(s.class)}</div></div></div>
      <ul>${(s.skills || []).map(k => `<li><span>${esc(k.name)}</span><span>${esc(k.level)}</span><span class="seg">${Array.from({ length: 10 }, (_, i) => `<i class="${i < Math.round((k.value || 0) / 10) ? 'f' : ''}"></i>`).join('')}</span></li>`).join('')}</ul></div>
    <div class="aboutp"><h5>Page header</h5><h3 style="font-size:28px">${esc(s.name)}</h3><p>${esc(s.role)}</p><p>${esc(s.intro)}</p>
      <h5 style="margin-top:18px">About text</h5>${(s.about || []).map(p => `<p>${esc(p)}</p>`).join('')}</div>`;
}

// ---------- discard + publish ----------
$('#publish').onclick = publish;
$('#discard').onclick = () => {
  if (!confirm('Throw away all changes since the last publish?')) return;
  [S.site, S.projects] = JSON.parse(S.orig); S.files.clear();
  renderRoomPanel(); showTab(S.tab); changed();
  if (S.room) { const r = room(); ['rug', 'cv', 'hologram'].forEach(k => S.room.swap(k, r[k] && roomSrc(r[k]))); for (let i = 0; i < 5; i++) S.room.swap('collage_' + (i + 1), r.collage?.[i] && roomSrc(r.collage[i]), r.collageCrop?.[i]); }
};

// fill in empty lists once at load, so opening an editor never counts as a change
function normalize(){
  const s = S.site; room(); crops();
  s.about ||= []; s.skills ||= []; s.learning ||= []; s.links ||= []; s.inspirations ||= {};
  for (const k of ['games', 'stories', 'films']) s.inspirations[k] ||= [];
  for (const p of S.projects) { p.journey ||= []; p.tools ||= []; p.images ||= []; if (p.cover && !p.images.includes(p.cover)) p.images.unshift(p.cover); }
}
const published = () => JSON.parse(S.orig)[0].room || {};

// ---------- start ----------
(async () => {
  setWho();
  const [site, pj] = await Promise.all([readContent('content/site.json'), readContent('content/projects.json')]);
  S.site = site; S.projects = pj.projects || [];
  normalize(); S.orig = snapshot();
  renderRoomPanel(); changed();
  if (!S.token && !sessionStorage.getItem('studio-seen')) { sessionStorage.setItem('studio-seen', '1'); openSignin(); }
  bootRoom();
})();
