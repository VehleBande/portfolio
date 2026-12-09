{
// Everything on the site comes from content/site.json and content/projects.json.
// To add or remove work, edit those files (or use /admin). No code changes needed.
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let SITE = {}, PROJECTS = [];
let workFilter = 'featured';
const isPhone = matchMedia('(max-width: 760px)').matches;

// ---------- starfield for the intro ----------
const sc = $('#stars'), sx = sc.getContext('2d');
let stars = [];
function sizeStars(){
  sc.width = innerWidth * devicePixelRatio; sc.height = innerHeight * devicePixelRatio;
  let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  stars = Array.from({length: 260}, () => ({x: r()*sc.width, y: r()*sc.height, z: r()*1.6+.3, t: r()*6}));
}
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function drawStars(t){
  if ($('#intro').hidden) return;
  sx.clearRect(0,0,sc.width,sc.height);
  for (const p of stars){
    const a = .45 + .55*Math.abs(Math.sin(t/900 + p.t));
    sx.fillStyle = `rgba(255,255,255,${calm ? .8 : a})`;
    sx.fillRect(p.x, p.y, p.z*devicePixelRatio, p.z*devicePixelRatio);
  }
  if (!calm) requestAnimationFrame(drawStars);
}
sizeStars(); addEventListener('resize', sizeStars); requestAnimationFrame(drawStars);

// ---------- rendering from data ----------
const byId = id => PROJECTS.find(p => p.id === id);
const card = p => `<button class="card" data-project="${esc(p.id)}">
  <div class="img" style="background-image:url('${esc(p.cover)}')"></div>
  <div class="txt"><h3>${esc(p.title)}</h3><p>${esc(p.summary)}</p></div></button>`;

function renderWork(){
  $('#workGrid').innerHTML = PROJECTS.filter(p => p.section === workFilter && p.cover).map(card).join('');
  document.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c.dataset.filter === workFilter));
}

function renderCommercial(){
  const p = PROJECTS.find(x => x.section === 'commercial');
  if (!p) { $('#commercial').hidden = true; return; }
  $('#commercialBody').innerHTML = `<div class="comm">
    <div class="comm-media">
      <img class="main" src="${esc(p.cover)}" alt="${esc(p.title)}" data-project="${esc(p.id)}">
      <div class="thumbs">${(p.images||[]).map((im,i) => `<button aria-label="Open image ${i+1}" data-project="${esc(p.id)}" data-index="${i}" style="background-image:url('${esc(im)}')"></button>`).join('')}</div>
    </div>
    <div>
      <span class="tag">My first commercial model</span>
      <h2>${esc(p.title)}</h2>
      <p>${esc(p.summary)}</p>
      <div class="stats">${(p.stats||[]).map(s => `<div class="stat"><b>${esc(s.value)}</b><span>${esc(s.label)}</span></div>`).join('')}</div>
      <p class="sub">${esc(p.story)}</p>
      ${p.credit ? `<p class="credit">${esc(p.credit)}</p>` : ''}
    </div></div>`;
}

const gameColours = ['#ff9a3c,#ef4b45','#4fd8ff,#6b5cff','#ffd166,#ff9a3c','#7cf2a6,#4fd8ff','#ef4b45,#6b5cff'];
function renderGames(){
  $('#gamesGrid').innerHTML = PROJECTS.filter(p => p.section === 'games').map((p,i) => `
    <button class="game" data-project="${esc(p.id)}" style="--g:linear-gradient(120deg,${gameColours[i%5]})">
      <h3>${esc(p.title)}</h3><p>${esc(p.summary)}</p><span class="more">${p.journey?.length ? 'See the journey →' : 'Open →'}</span></button>`).join('');
}

function renderSite(){
  document.querySelectorAll('[data-bind]').forEach(el => el.textContent = SITE[el.dataset.bind] || '');
  $('#aboutText').innerHTML = (SITE.about||[]).map(t => `<p>${esc(t)}</p>`).join('');
  $('#skills').innerHTML = (SITE.skills||[]).map(sk => {
    const n = Math.max(0, Math.min(10, Math.round((+sk.value || 0) / 10)));
    const seg = Array.from({length: 10}, (_, i) => `<i class="${i < n ? 'on' : ''}" style="--i:${i}"></i>`).join('');
    return `<li><span class="nm">${esc(sk.name)}</span><span class="seg" aria-hidden="true">${seg}</span><span class="lv">${esc(sk.level)}</span></li>`;
  }).join('');
  $('#lvl').textContent = `LVL ${SITE.level || '1'} // CLASS: ${(SITE.class || 'Creator').toUpperCase()}`;
  $('#avatar').textContent = SITE.initials || String(SITE.handle || SITE.name || '').split(/[_\s]+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const ins = SITE.inspirations || {};
  $('#inspireList').innerHTML = [['Games','games'],['Stories','stories'],['Films & shows','films']].map(([h,k]) =>
    `<div><h3>${h}</h3><ul>${(ins[k]||[]).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('');
  $('#learningList').innerHTML = (SITE.learning||[]).map(l => `<li><b>${esc(l.what)}</b><p>${esc(l.note)}</p></li>`).join('');
  const m = $('#mailLink'); m.textContent = SITE.email || ''; m.href = 'mailto:' + (SITE.email || '');
  const links = (SITE.links||[]).filter(l => l.url);
  if (SITE.cv) links.unshift({label: 'Download my CV', url: SITE.cv});
  $('#linkList').innerHTML = links.map(l => `<a class="btn ghost" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('');
  $('#year').textContent = new Date().getFullYear();
  // My CV panel: the real CV once it is uploaded in Studio (PDF shown inline), otherwise the room's CV picture
  const cvBox = $('#cvView');
  if (SITE.cv) cvBox.innerHTML = /\.pdf($|\?)/i.test(SITE.cv)
    ? `<object class="cv-pdf" data="${esc(SITE.cv)}#view=FitH" type="application/pdf"><img class="cv-img" src="${esc(SITE.room?.cv || 'assets/swap/cv.png')}" alt="CV"></object>`
    : `<img class="cv-img" src="${esc(SITE.cv)}" alt="CV">`;
  else cvBox.innerHTML = `<img class="cv-img" src="${esc(SITE.room?.cv || 'assets/swap/cv.png')}" alt="CV">`;
  $('#cvLinks').innerHTML = SITE.cv ? `<a class="btn" href="${esc(SITE.cv)}" target="_blank" rel="noopener" download="CV.pdf">Download my CV</a>` : '';
}

// ---------- project modal ----------
// The journey: a step-by-step timeline (title, text, optional picture or clip), added in Studio.
function journeyHtml(p){
  const steps = (p.journey || []).filter(j => j.title || j.text || j.image || j.video);
  if (steps.length) return `<h3 class="j-head">The journey</h3><ol class="journey">${steps.map((j, i) => `<li><span class="j-n">${i + 1}</span><div>
      ${j.title ? `<h4>${esc(j.title)}</h4>` : ''}${j.text ? `<p>${esc(j.text)}</p>` : ''}
      ${j.video ? `<video src="${esc(j.video)}" controls muted loop playsinline></video>` : j.image ? `<img src="${esc(j.image)}" alt="${esc(j.title || p.title)}" loading="lazy">` : ''}</div></li>`).join('')}</ol>`;
  if (p.section === 'games') return `<div class="j-empty"><b>Content not uploaded yet</b><span>The journey of building this game is coming soon.</span></div>`;
  return '';
}
function openProject(id, index = 0){
  const p = byId(id); if (!p) return;
  const imgs = p.images || [];
  $('#modalBody').innerHTML = `
    ${p.video ? `<video class="m-main" src="${esc(p.video)}" controls muted loop playsinline poster="${esc(p.cover||'')}"></video>` : ''}
    ${imgs.length ? `<img class="m-main" id="mImg" src="${esc(imgs[index]||imgs[0])}" alt="${esc(p.title)}" ${p.video?'style="margin-top:10px"':''}>` : ''}
    ${imgs.length > 1 ? `<div class="m-strip">${imgs.map((im,i) => `<button data-i="${i}" class="${i===index?'on':''}" style="background-image:url('${esc(im)}')" aria-label="Image ${i+1}"></button>`).join('')}</div>` : ''}
    <h2 id="mTitle" style="margin-top:14px">${esc(p.title)}</h2>
    <p>${esc(p.story || p.summary)}</p>
    ${p.credit ? `<p class="credit">${esc(p.credit)}</p>` : ''}
    <div class="tools">${(p.tools||[]).map(t => `<span>${esc(t)}</span>`).join('')}</div>
    ${journeyHtml(p)}`;
  $('#modal').hidden = false; $('#modalClose').focus();
}
$('#modalBody').addEventListener('click', e => {
  const b = e.target.closest('[data-i]'); if (!b) return;
  const p = $('#mImg'); p.src = b.style.backgroundImage.slice(5,-2);
  document.querySelectorAll('.m-strip button').forEach(x => x.classList.toggle('on', x === b));
});
const closeModal = () => { $('#modal').hidden = true; $('#modalBody').innerHTML = ''; };
$('#modalClose').onclick = closeModal;
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

// One click handler for project cards everywhere (page, drawer).
document.addEventListener('click', e => {
  const c = e.target.closest('[data-project]');
  if (c) { openProject(c.dataset.project, +(c.dataset.index||0)); return; }
  const f = e.target.closest('.chip');
  if (f) { workFilter = f.dataset.filter; renderWork(); if (!$('#drawer').hidden) openSection('work'); }
});
addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#modal').hidden) closeModal(); else closeDrawer(); } });

// ---------- views ----------
function closeIntro(){ $('#intro').classList.add('out'); setTimeout(() => $('#intro').hidden = true, 700); }
function showPage(hash){
  $('#room').hidden = true; $('#page').hidden = false; closeIntro();
  if (roomApi) roomApi.pause();
  if (hash) setTimeout(() => document.getElementById(hash)?.scrollIntoView(), 50);
}
let roomApi = null;
async function showRoom(){
  $('#page').hidden = true; $('#room').hidden = false; closeIntro();
  if (roomApi) { roomApi.resume(); return; }
  try {
    const mod = await import('./room.js?v=20261209h');
    roomApi = await mod.startRoom($('#roomCanvas'), {
      onOpen: openSection,
      onHover: (label, x, y) => {
        const h = $('#hoverLabel');
        if (!label) { h.hidden = true; return; }
        h.hidden = false; h.textContent = label; h.style.left = x + 'px'; h.style.top = y + 'px';
      },
      onReady: () => $('#roomLoading').hidden = true,
      canFocus: () => innerWidth > 760,
      sidebarWidth: () => $('#drawer').hidden ? 0 : $('#drawer').offsetWidth,
      onProgress: b => $('#roomLoading').textContent = `Loading the room… ${(b / 1048576).toFixed(1)} MB`,
      swaps: SITE.room || {}
    });
  } catch (err) {
    console.error(err);
    $('#roomLoading').textContent = "The room couldn't load here, so here's the scroll version.";
    setTimeout(() => showPage(), 1500);
  }
}

// Room objects open the matching section in a side drawer.
function openSection(target){
  const [id, filter] = String(target).split(':');
  if (filter) { workFilter = filter; renderWork(); }
  const sec = document.getElementById(id); if (!sec) return;
  const body = $('#drawerBody'); body.innerHTML = '';
  const copy = sec.cloneNode(true); copy.removeAttribute('id'); copy.hidden = false;
  copy.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
  copy.querySelectorAll('.holo').forEach(h => h.classList.add('play'));
  copy.querySelectorAll('video').forEach(v => { v.muted = true; v.play?.().catch(()=>{}); });
  body.append(copy); $('#drawer').hidden = false; $('#roomHint').hidden = true;
  openedAt = performance.now();
}
// Phones send a click a moment after a tap. If the sidebar has just opened under the finger, that click
// must not press whatever button or tab now sits there, so clicks in the sidebar are ignored for a moment.
let openedAt = -1e9;
document.addEventListener('click', e => {
  if (performance.now() - openedAt < 600 && e.target.closest?.('#drawer')) { e.preventDefault(); e.stopPropagation(); }
}, true);
function closeDrawer(){ $('#drawer').hidden = true; roomApi?.unfocus(); }
$('#drawerClose').onclick = closeDrawer;
document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { roomApi?.unfocus(); openSection(b.dataset.open); });

$('#enterRoom').onclick = showRoom;
$('#justScroll').onclick = () => showPage();
$('#toScroll').onclick = () => showPage();
$('#toRoom').onclick = showRoom;
if (isPhone) { $('#justScroll').className = 'btn primary'; $('#enterRoom').className = 'btn ghost'; $('#justScroll').after($('#enterRoom')); }

// play the hologram boot-up when About scrolls into view
const holoObs = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('play'); holoObs.unobserve(e.target); } }), {threshold: .3});
holoObs.observe($('#about .holo'));

// ---------- load content ----------
Promise.all([fetch('content/site.json').then(r => r.json()), fetch('content/projects.json').then(r => r.json())])
  .then(([s, p]) => { SITE = s; PROJECTS = p.projects || []; renderSite(); renderWork(); renderCommercial(); renderGames(); })
  .catch(err => { console.error(err); $('.lead').textContent = "Couldn't load the content files."; });
}
