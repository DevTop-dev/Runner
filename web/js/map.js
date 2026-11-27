// Saját, könnyű műholdas térkép: nincs külső könyvtár és nem kell bankkártyás Google-fiók.
import { CLUJ } from '../geo.js';
import { getConfig } from './api.js';
import { t } from './lang.js';
import { h, icon } from './ui.js';

const NS = 'http://www.w3.org/2000/svg', MIN_Z = 12, MAX_Z = 19, MAX_TILE_Z = 18;
const worldX = (lng, z) => ((lng + 180) / 360) * 256 * 2 ** z;
const worldY = (lat, z) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; };
const unX = (x, z) => (x / (256 * 2 ** z)) * 360 - 180;
const unY = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / (256 * 2 ** z)))) * 180) / Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createMap({ onTap, onDrag, center = [CLUJ.center.latitude, CLUJ.center.longitude], zoom = 14 } = {}) {
  const tileLayer = h('div', { class: 'tiles' });
  const svg = document.createElementNS(NS, 'svg');
  const credit = h('div', { class: 'credit' });
  const zoomBox = h('div', { class: 'zoom' },
    h('button', { type: 'button', 'aria-label': t('map.zoomIn'), onclick: () => zoomBy(1) }, icon('plus', 18)),
    h('button', { type: 'button', 'aria-label': t('map.zoomOut'), onclick: () => zoomBy(-1) }, icon('minus', 18)));
  const el = h('div', { class: 'map', 'data-testid': 'map' }, tileLayer, svg, zoomBox, credit);
  let c = { lat: center[0], lng: center[1] }, z = zoom, template = null, data = {}, pendingFit = null, queued = false;
  const tiles = new Map();

  getConfig().then((cfg) => { template = cfg.tiles; credit.textContent = `${t('map.credit')} ${cfg.attribution}`; draw(); });

  const size = () => [el.clientWidth, el.clientHeight];
  function limit() {
    z = clamp(z, MIN_Z, MAX_Z);
    c = { lat: clamp(c.lat, CLUJ.minLat, CLUJ.maxLat), lng: clamp(c.lng, CLUJ.minLng, CLUJ.maxLng) };
  }
  const toScreen = (lat, lng) => { const [w, hh] = size(); return [worldX(lng, z) - worldX(c.lng, z) + w / 2, worldY(lat, z) - worldY(c.lat, z) + hh / 2]; };
  const fromScreen = (x, y) => { const [w, hh] = size(); return [unY(worldY(c.lat, z) + y - hh / 2, z), unX(worldX(c.lng, z) + x - w / 2, z)]; };

  function draw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } }
  function paint() {
    const [w, hh] = size();
    if (!w || !hh) return;
    if (pendingFit) { const p = pendingFit; pendingFit = null; fit(p); }
    limit();
    if (template) paintTiles(w, hh);
    paintOverlay(w, hh);
  }
  function place(img, tz, x, y, w, hh) {
    const s = 2 ** (z - tz), ox = worldX(c.lng, tz), oy = worldY(c.lat, tz);
    img.style.transform = `translate(${(x * 256 - ox) * s + w / 2}px, ${(y * 256 - oy) * s + hh / 2}px) scale(${s * 1.004})`;
  }
  function paintTiles(w, hh) {
    const tz = clamp(Math.round(z), MIN_Z, MAX_TILE_Z), s = 2 ** (z - tz);
    const ox = worldX(c.lng, tz), oy = worldY(c.lat, tz), need = new Set();
    for (let x = Math.floor((ox - w / 2 / s) / 256); x <= Math.floor((ox + w / 2 / s) / 256); x++) {
      for (let y = Math.floor((oy - hh / 2 / s) / 256); y <= Math.floor((oy + hh / 2 / s) / 256); y++) {
        const key = `${tz}/${x}/${y}`; need.add(key);
        if (!tiles.has(key)) {
          const img = h('img', { alt: '', draggable: 'false' });
          const t = { img, tz, x, y, ready: false };
          img.onload = () => { t.ready = true; img.classList.add('on'); draw(); };
          img.onerror = () => { t.ready = true; };
          img.src = template.replace('{z}', tz).replace('{x}', x).replace('{y}', y);
          tiles.set(key, t); tileLayer.append(img);
        }
      }
    }
    const loading = [...need].some((k) => !tiles.get(k).ready);
    for (const [key, t] of tiles) {
      // a régi nagyítású csempék addig maradnak, amíg az újak betöltődnek
      if (!need.has(key) && (!loading || Math.abs(t.tz - tz) > 2 || tiles.size > 150)) { t.img.remove(); tiles.delete(key); continue; }
      t.img.style.zIndex = t.tz === tz ? 2 : 1;
      place(t.img, t.tz, t.x, t.y, w, hh);
    }
  }
  const node = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; return n; };
  function paintOverlay(w, hh) {
    svg.setAttribute('viewBox', `0 0 ${w} ${hh}`);
    const out = [];
    const line = (path, cls) => { if (path?.length > 1) out.push(node('polyline', { class: cls, points: path.map((p) => toScreen(p[0], p[1]).map((v) => v.toFixed(1)).join(',')).join(' ') })); };
    const pin = (p, label, cls, r = 13, onclick) => {
      const [x, y] = toScreen(p[0], p[1]);
      const g = node('g', { class: `pin ${cls}`, transform: `translate(${x},${y})` });
      g.append(node('circle', { r }));
      if (label) g.append(node('text', { y: 4.500 }, label));
      if (onclick) g.addEventListener('click', onclick);
      out.push(g);
    };
    line(data.plan, 'plan'); line(data.plan, 'plan-core');
    line(data.track, 'track-edge'); line(data.track, 'track');
    if (data.me) pin(data.me, '', 'me', 9);
    for (const p of data.places || []) pin([p.lat, p.lng], '★', 'place', 12, p.onclick);
    (data.points || []).forEach((p, i, all) => {
      if (i === 0) pin(p, t('pin.start'), 'start'); else if (i === all.length - 1) pin(p, t('pin.finish'), 'finish'); else pin(p, '', 'mid', 6);
    });
    if (!data.points?.length && data.plan?.length > 1) pin(data.plan[0], t('pin.start'), 'start');
    svg.replaceChildren(...out);
  }

  function zoomBy(dz, x, y) {
    const [w, hh] = size(), px = x ?? w / 2, py = y ?? hh / 2;
    const [lat, lng] = fromScreen(px, py);
    z = clamp(z + dz, MIN_Z, MAX_Z);
    c = { lat: unY(worldY(lat, z) - (py - hh / 2), z), lng: unX(worldX(lng, z) - (px - w / 2), z) };
    draw();
  }
  function fit(path) {
    if (!path?.length) return;
    const [w, hh] = size();
    if (!w || !hh) { pendingFit = path; return; }
    const lats = path.map((p) => p[0]), lngs = path.map((p) => p[1]);
    const a = Math.min(...lats), b = Math.max(...lats), d = Math.min(...lngs), e = Math.max(...lngs);
    const dx = Math.max(1e-9, worldX(e, 0) - worldX(d, 0)), dy = Math.max(1e-9, worldY(a, 0) - worldY(b, 0));
    z = clamp(Math.log2(Math.min((w * 0.78) / dx, (hh * 0.72) / dy)), MIN_Z, 17.500);
    c = { lat: (a + b) / 2, lng: (d + e) / 2 };
    draw();
  }

  // húzás, két ujjas nagyítás, koppintás
  const pointers = new Map();
  let moved = 0, multi = false;
  const local = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.zoom') || e.target.closest('.pin.place')) return;
    el.setPointerCapture(e.pointerId);
    if (!pointers.size) { moved = 0; multi = false; } else multi = true;
    pointers.set(e.pointerId, local(e));
  });
  el.addEventListener('pointermove', (e) => {
    const old = pointers.get(e.pointerId);
    if (!old) return;
    const now = local(e), other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
    pointers.set(e.pointerId, now);
    const dx = now[0] - old[0], dy = now[1] - old[1];
    moved += Math.abs(dx) + Math.abs(dy);
    if (other) {
      const before = Math.hypot(old[0] - other[0], old[1] - other[1]), after = Math.hypot(now[0] - other[0], now[1] - other[1]);
      if (before > 10 && after > 10) zoomBy(Math.log2(after / before), (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
    } else if (moved > 6) {
      c = { lat: unY(worldY(c.lat, z) - dy, z), lng: unX(worldX(c.lng, z) - dx, z) };
      limit(); draw(); onDrag?.();
    }
  });
  const up = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && !pointers.size && !multi && moved <= 8) onTap?.(fromScreen(...local(e)));
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(-Math.sign(e.deltaY) * 0.5, ...local(e)); }, { passive: false });

  const observer = new ResizeObserver(draw);
  observer.observe(el);

  return {
    el, fit,
    set(next) { data = { ...data, ...next }; draw(); },
    goTo(p, nextZoom) { c = { lat: p[0], lng: p[1] }; if (nextZoom) z = nextZoom; draw(); },
    screen: (p) => toScreen(p[0], p[1]),
    destroy() { observer.disconnect(); },
  };
}
