// Moteur commun des pages infinies LEGACY : fond à points, logo, vidéo au centre, branches reliées par des câbles.
// Chaque page définit window.PAGE = { hd, leger, contenu: ({ ph, clip }) => [branches] } avant ce fichier.
{
const $ = s => document.querySelector(s);
const PAGE = window.PAGE;
const monde = $('#monde'), scene = $('#scene'), cv = $('#pts'), ctx = cv.getContext('2d'), svg = $('#cables');
const ZMIN = 0.00001, ZMAX = 2.4;   // dézoom quasi sans fin : le logo devient un point, les points restent
const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
const doigt = matchMedia('(pointer: coarse)').matches;
if (doigt) $('#aide').textContent = 'Pince pour zoomer · glisse pour te déplacer';

// ---------- petites briques de contenu
const rougeSi = txt => /^(Aujourd'hui|Après)/.test(txt || '');
const ph = (src, w, h, txt, cls = '') => `<figure${cls ? ` class="${cls}"` : ''}><img src="img/${src}.jpg" width="${w}" height="${h}" alt="${txt || ''}" loading="lazy" decoding="async"><figcaption class="${rougeSi(txt) ? 'r' : ''}">${txt || '&nbsp;'}</figcaption></figure>`;
const clip = (src, txt, rouge, w = 210, h = Math.round(w * 16 / 9)) => `<figure><video class="boucle" src="clips/${src}.mp4" poster="clips/${src}.jpg" width="${w}" height="${h}" muted loop playsinline preload="none" aria-label="${txt}"></video><figcaption class="${rouge ? 'r' : ''}">${txt}</figcaption></figure>`;
const BR = PAGE.contenu({ ph, clip });

// ---------- menu du bas
$('#aller').innerHTML = [['video', 'Vidéo'], ...BR.map(b => [b.id, b.nav || b.titre])]
  .map(([v, t], i) => `<button data-v="${v}"${i ? '' : ' class="on"'}>${t}</button>`).join('');

// ---------- on pose tout dans le monde
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
for (const b of BR) {
  b.hubEl = el('div', `hub ${b.cote}`, `<b>${b.titre}</b><span>${b.sous}</span>`);
  monde.append(b.hubEl);
  b.cartes.forEach(c => { c.el = el('div', `carte ${c.cls || ''}`, `<h3>${c.t}</h3>${c.h}`); monde.append(c.el); });
}
const VID = { x: -600, y: -337, w: 1200, h: 675 };
const pose = (e, x, y) => { e.style.left = x + 'px'; e.style.top = y + 'px'; return { x, y, w: e.offsetWidth, h: e.offsetHeight }; };
const ns = 'http://www.w3.org/2000/svg';
const trace = (d, cls) => { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); svg.append(p); };
const port = (x, y, r) => { const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', 7); c.setAttribute('class', 'port' + (r ? ' r' : '')); svg.append(c); };
const courbe = (a, b, vert) => {
  if (vert) { const k = (b.y - a.y) * 0.5; return `M${a.x} ${a.y} C${a.x} ${a.y + k} ${b.x} ${b.y - k} ${b.x} ${b.y}`; }
  const k = (b.x - a.x) * 0.5; return `M${a.x} ${a.y} C${a.x + k} ${a.y} ${b.x - k} ${b.y} ${b.x} ${b.y}`;
};
const boites = {};
function dispose() {
  svg.textContent = '';
  const tout = { x0: VID.x, y0: VID.y, x1: VID.x + VID.w, y1: VID.y + VID.h };
  const ajoute = r => { tout.x0 = Math.min(tout.x0, r.x); tout.y0 = Math.min(tout.y0, r.y); tout.x1 = Math.max(tout.x1, r.x + r.w); tout.y1 = Math.max(tout.y1, r.y + r.h); };
  boites.video = { ...VID };
  for (const b of BR) {
    const hw = b.hubEl.offsetWidth, hh = b.hubEl.offsetHeight;
    let hub, pres, loin, depart;
    const rs = [];
    if (b.cote === 'g' || b.cote === 'd') {
      const s = b.cote === 'g' ? -1 : 1;
      hub = pose(b.hubEl, s < 0 ? -760 - hw : 760, -hh / 2);
      pres = { x: s < 0 ? hub.x + hw + 20 : hub.x - 20, y: 0 };
      loin = { x: s < 0 ? hub.x - 30 : hub.x + hw + 30, y: 0 };
      depart = { x: s < 0 ? VID.x : VID.x + VID.w, y: 0 };
      const hs = b.cartes.map(c => c.el.offsetHeight), gap = 56;
      let y = -(hs.reduce((a, v) => a + v, 0) + gap * (hs.length - 1)) / 2;
      b.cartes.forEach((c, i) => {
        const w = c.el.offsetWidth, zig = i % 2 ? 90 : 0;
        const r = pose(c.el, s < 0 ? loin.x - 360 - zig - w : loin.x + 360 + zig, y); rs.push(r); y += hs[i] + gap;
        const p = { x: s < 0 ? r.x + r.w : r.x, y: r.y + Math.min(70, r.h / 2) };
        trace(courbe(loin, p), 'c'); port(p.x, p.y);
      });
    } else {
      const s = b.cote === 'h' ? -1 : 1, cx = b.cx || 0;
      hub = pose(b.hubEl, cx - hw / 2, s < 0 ? -2000 - hh : 1820);
      pres = { x: cx, y: s < 0 ? hub.y + hh + 20 : hub.y - 20 };
      loin = { x: cx, y: s < 0 ? hub.y - 30 : hub.y + hh + 30 };
      depart = { x: Math.max(-480, Math.min(480, cx * 0.4)), y: s < 0 ? VID.y : VID.y + VID.h };
      const ws = b.cartes.map(c => c.el.offsetWidth), gap = 64;
      let x = cx - (ws.reduce((a, v) => a + v, 0) + gap * (ws.length - 1)) / 2;
      b.cartes.forEach((c, i) => {
        const h = c.el.offsetHeight, zig = i % 2 ? 90 : 0;
        const r = pose(c.el, x, s < 0 ? loin.y - 340 - zig - h : loin.y + 340 + zig); rs.push(r); x += ws[i] + gap;
        const p = { x: r.x + r.w / 2, y: s < 0 ? r.y + r.h : r.y };
        trace(courbe(loin, p, true), 'c'); port(p.x, p.y);
      });
    }
    const vert = b.cote === 'h' || b.cote === 'b';
    const d = courbe(depart, pres, vert);
    trace(d, 'c'); trace(d, 'pouls'); port(depart.x, depart.y, 1); port(pres.x, pres.y, 1); port(loin.x, loin.y);
    const z = [hub, ...rs].reduce((a, r) => ({ x0: Math.min(a.x0, r.x), y0: Math.min(a.y0, r.y), x1: Math.max(a.x1, r.x + r.w), y1: Math.max(a.y1, r.y + r.h) }), { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 });
    boites[b.id] = { x: z.x0, y: z.y0, w: z.x1 - z.x0, h: z.y1 - z.y0 };
    rs.forEach(ajoute); ajoute(hub);
  }
  boites.tout = { x: tout.x0, y: tout.y0, w: tout.x1 - tout.x0, h: tout.y1 - tout.y0 };
}

// ---------- caméra : le point du monde au centre de l'écran + le zoom
let cam = { x: 0, y: 0, z: 0.5 };
const zone = () => { const W = innerWidth, H = innerHeight, haut = W <= 700 ? 84 : 70, bas = 80; return { W, H, cy: (haut + H - bas) / 2, h: H - haut - bas }; };
function dessine() {
  const W = innerWidth, H = innerHeight, tx = W / 2 - cam.x * cam.z, ty = H / 2 - cam.y * cam.z;
  monde.style.transform = `translate(${tx}px,${ty}px) scale(${cam.z})`;
  points(W, H, tx, ty);
  if (!attente) attente = setTimeout(boucles, 180);
}
// petites vidéos des athlètes : elles tournent seulement quand on les voit
let attente = 0;
const petites = [...document.querySelectorAll('video.boucle')];
petites.forEach(v => { v.muted = true; });
function boucles() {
  attente = 0;
  const W = innerWidth, H = innerHeight;
  for (const v of petites) {
    const r = v.getBoundingClientRect();
    const vue = r.width > 70 && r.right > 0 && r.left < W && r.bottom > 0 && r.top < H;
    if (vue && v.paused) v.play().catch(() => {});
    else if (!vue && !v.paused) v.pause();
  }
}
// fond infini : grille de points qui garde la même densité à tous les zooms
function points(W, H, tx, ty) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0b0b0c'; ctx.fillRect(0, 0, W, H);
  const r = 2600 * cam.z, g = ctx.createRadialGradient(tx, ty, 0, tx, ty, Math.max(r, 1));   // halo rouge très doux derrière la vidéo
  g.addColorStop(0, 'rgba(211,19,27,0.10)'); g.addColorStop(1, 'rgba(211,19,27,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const S0 = 48, k = Math.ceil(Math.log(12 / (S0 * cam.z)) / Math.log(4));
  const sp = S0 * 4 ** k * cam.z;               // écart à l'écran entre 12 et 48 px
  const f = Math.min(1, Math.max(0, (sp - 12) / 22)), fin = f * f * (3 - 2 * f);
  const i0 = Math.floor(-tx / sp), i1 = Math.ceil((W - tx) / sp), j0 = Math.floor(-ty / sp), j1 = Math.ceil((H - ty) / sp);
  for (const [gros, a] of [[false, 0.3 * fin], [true, 0.42]]) {
    if (a < 0.01) continue;
    ctx.fillStyle = `rgba(245,244,240,${a})`;
    const d = gros ? 2 : 1.6;
    for (let i = i0; i <= i1; i++) {
      const surX = ((i % 4) + 4) % 4 === 0;
      for (let j = j0; j <= j1; j++) {
        if ((surX && ((j % 4) + 4) % 4 === 0) !== gros) continue;
        ctx.fillRect(tx + i * sp - d / 2, ty + j * sp - d / 2, d, d);
      }
    }
  }
}
const borne = z => Math.min(ZMAX, Math.max(ZMIN, z));
function zoomSur(sx, sy, f) {
  const W = innerWidth, H = innerHeight, wx = cam.x + (sx - W / 2) / cam.z, wy = cam.y + (sy - H / 2) / cam.z;
  cam.z = borne(cam.z * f); cam.x = wx - (sx - W / 2) / cam.z; cam.y = wy - (sy - H / 2) / cam.z; dessine();
}
const cadre = (b, marge = 0.9) => { const Z = zone(); const z = borne(Math.min(Z.W * marge / b.w, Z.h * marge / b.h)); return { z, x: b.x + b.w / 2, y: b.y + b.h / 2 - (Z.cy - Z.H / 2) / z }; };
let vol = 0;
function vole(c, ms = 900) {
  cancelAnimationFrame(vol);
  if (calme) { cam = { ...c }; dessine(); return; }
  const a = { ...cam }, t0 = performance.now(), la = Math.log(a.z), lb = Math.log(c.z);
  const pas = t => {
    let u = Math.min(1, (t - t0) / ms); u = u < .5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
    cam.z = Math.exp(la + (lb - la) * u); cam.x = a.x + (c.x - a.x) * u; cam.y = a.y + (c.y - a.y) * u; dessine();
    if (u < 1) vol = requestAnimationFrame(pas);
  };
  vol = requestAnimationFrame(pas);
}
const depart = () => { const large = innerWidth > 700; return cadre(large ? { x: -1500, y: -500, w: 3000, h: 1000 } : { x: -620, y: -360, w: 1240, h: 720 }, 0.96); };

// ---------- souris, doigts, clavier
const pts = new Map(); let bouge = 0, pinc = null;
const aide = $('#aide'); const cache = () => aide.classList.add('parti');
scene.addEventListener('pointerdown', e => {
  if (e.target.closest('video:not([muted])') && e.target.closest('.video')) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); bouge = 0; cancelAnimationFrame(vol); scene.classList.add('tire');
  if (pts.size === 2) { const [p, q] = [...pts.values()]; pinc = { d: Math.hypot(p.x - q.x, p.y - q.y), m: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } }; }
});
scene.addEventListener('pointermove', e => {
  const p = pts.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; bouge += Math.abs(dx) + Math.abs(dy);
  if (pts.size === 1) { cam.x -= dx / cam.z; cam.y -= dy / cam.z; dessine(); }
  else if (pts.size === 2 && pinc) {
    const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    cam.x -= (m.x - pinc.m.x) / cam.z; cam.y -= (m.y - pinc.m.y) / cam.z; zoomSur(m.x, m.y, d / pinc.d); pinc = { d, m };
  }
  if (bouge > 8) { cache(); if (!scene.hasPointerCapture(e.pointerId)) scene.setPointerCapture(e.pointerId); }
});
const lache = e => { pts.delete(e.pointerId); if (pts.size < 2) pinc = null; if (!pts.size) scene.classList.remove('tire'); };
scene.addEventListener('pointerup', lache); scene.addEventListener('pointercancel', lache);
scene.addEventListener('wheel', e => {
  e.preventDefault(); cancelAnimationFrame(vol); cache();
  const d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
  zoomSur(e.clientX, e.clientY, Math.exp(-d * (e.ctrlKey ? 0.012 : 0.0022)));
}, { passive: false });
// un clic (sans glisser) sur une carte ou un titre : on s'en approche
scene.addEventListener('click', e => {
  if (bouge > 8) return;
  const c = e.target.closest('.carte, .hub'); if (!c) return;
  vole(cadre({ x: parseFloat(c.style.left), y: parseFloat(c.style.top), w: c.offsetWidth, h: c.offsetHeight }, 0.8));
});

// ---------- la vidéo : sur le site, le lecteur YouTube (chargé seulement au clic) ;
// sur la maquette, la HD découpée en petits morceaux, avec une copie légère en secours
let demarre;
if (PAGE.youtube) {
  demarre = () => {
    const f = document.createElement('iframe');
    f.className = 'yt'; f.title = 'Vidéo YouTube';
    f.src = `https://www.youtube-nocookie.com/embed/${PAGE.youtube}?autoplay=1&rel=0&playsinline=1`;
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true;
    $('#video').append(f);
  };
} else {
  const lecteur = $('#lecteur');
  let secours = false;
  const leger = () => { if (secours) return; secours = true; const t = lecteur.currentTime, joue = !lecteur.paused; lecteur.src = PAGE.leger; lecteur.currentTime = t; if (joue) lecteur.play().catch(() => {}); };
  if (window.Hls && Hls.isSupported()) {
    const hls = new Hls({ maxBufferLength: 30 });
    hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) { hls.destroy(); leger(); } });
    hls.loadSource(PAGE.hd); hls.attachMedia(lecteur);
    lecteur.addEventListener('error', () => { if (!secours) { hls.destroy(); leger(); } });
  } else if (lecteur.canPlayType('application/vnd.apple.mpegurl')) {
    lecteur.src = PAGE.hd; lecteur.addEventListener('error', leger, { once: true });
  } else leger();
  lecteur.addEventListener('play', () => { $('#voile').hidden = true; lecteur.controls = true; });
  demarre = () => lecteur.play().catch(() => {});
}
const nav = $('#aller');
const bords = () => { nav.classList.toggle('suite', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4); nav.classList.toggle('avant', nav.scrollLeft > 4); };
nav.addEventListener('scroll', bords, { passive: true }); addEventListener('resize', bords); bords();
const actif = id => document.querySelectorAll('nav button').forEach(b => {
  const on = b.dataset.v === id; b.classList.toggle('on', on);
  if (on) nav.scrollTo({ left: b.offsetLeft - (nav.clientWidth - b.offsetWidth) / 2, behavior: calme ? 'auto' : 'smooth' });
});
$('#voile').addEventListener('click', e => {
  e.stopPropagation(); e.currentTarget.hidden = true; cache();
  demarre(); vole(cadre(boites.video, 0.94)); actif('video');
});
$('#aller').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const id = b.dataset.v;
  actif(id); cache(); vole(id === 'video' ? depart() : cadre(boites[id], 0.92));
});
$('#plus').addEventListener('click', () => vole({ ...cam, z: borne(cam.z * 1.6) }, 350));
$('#moins').addEventListener('click', () => vole({ ...cam, z: borne(cam.z / 1.6) }, 350));
$('#tout').addEventListener('click', () => { actif(''); vole(cadre(boites.tout, 0.94)); });
addEventListener('keydown', e => {
  if (e.target.closest('video')) return;
  const pas = 120 / cam.z;
  if (e.key === '+' || e.key === '=') zoomSur(innerWidth / 2, innerHeight / 2, 1.25);
  else if (e.key === '-') zoomSur(innerWidth / 2, innerHeight / 2, 0.8);
  else if (e.key === 'ArrowLeft') { cam.x -= pas; dessine(); }
  else if (e.key === 'ArrowRight') { cam.x += pas; dessine(); }
  else if (e.key === 'ArrowUp') { cam.y -= pas; dessine(); }
  else if (e.key === 'ArrowDown') { cam.y += pas; dessine(); }
});
addEventListener('resize', dessine);

// ---------- départ : on arrive de très loin, le logo grossit, la vidéo se pose au centre
const lance = () => {
  dispose();
  const fin = depart();
  cam = { x: 0, y: -100, z: Math.max(ZMIN, fin.z * 0.03) }; dessine();
  if (calme) { cam = fin; dessine(); } else setTimeout(() => vole(fin, 1900), 250);
};
(document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(lance, lance);
}
