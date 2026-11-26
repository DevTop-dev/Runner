// Közös GPS-logika: ugyanez a fájl fut a telefonon és a szerveren,
// így a gyerek ugyanazt a távot látja, amit a szerver ellenőriz.

export const CLUJ = {
  minLat: 46.69, maxLat: 46.84, minLng: 23.47, maxLng: 23.73,
  center: { latitude: 46.7712, longitude: 23.6036 },
};

export const GPS = {
  maxAccuracy: 25,    // m – ennél pontatlanabb mérést eldobunk
  maxRunSpeed: 8.5,   // m/s (~30 km/h) – e fölött jármű / GPS-ugrás
  minStep: 8,         // m – ennél kisebb elmozdulás még GPS-remegés lehet
  maxGap: 30,         // s – hosszabb jelkimaradás alatti táv nem számít
  stillSpeed: 0.5,    // m/s – a telefon szerint áll
  offRoute: 35,       // m – ennél messzebb = letért az útvonalról
  processNoise: 2,    // Kalman-szűrő
};

export function inCluj(lat, lng) {
  return lat >= CLUJ.minLat && lat <= CLUJ.maxLat && lng >= CLUJ.minLng && lng <= CLUJ.maxLng;
}

export function meters(aLat, aLng, bLat, bLng) {
  const R = 6371008.8, rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** path: [[lat,lng], ...] */
export function pathLength(path) {
  let d = 0;
  for (let i = 1; i < path.length; i++) d += meters(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]);
  return d;
}

export function distanceToPath(lat, lng, path) {
  if (!path || path.length === 0) return Infinity;
  if (path.length === 1) return meters(lat, lng, path[0][0], path[0][1]);
  const ky = 111195, kx = ky * Math.cos(lat * Math.PI / 180);
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const ax = (path[i - 1][1] - lng) * kx, ay = (path[i - 1][0] - lat) * ky;
    const bx = (path[i][1] - lng) * kx, by = (path[i][0] - lat) * ky;
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const u = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(ax + u * dx, ay + u * dy));
  }
  return best;
}

/** Egy pont: [idő_ms, lat, lng, pontosság_m, sebesség_m/s vagy -1, hamis(0/1)] */
export function createTracker(plan) {
  const s = {
    distance: 0, fastDistance: 0, startT: null, lastT: null, speed: 0,
    anchor: null, filter: null, track: [], accepted: 0, outside: 0,
    onRoute: 0, offBy: 0, mocked: false, accuracy: null, position: null,
  };

  function add(p) {
    const [t, lat, lng, acc, spd, mocked] = p;
    if (![t, lat, lng, acc].every(Number.isFinite)) return false;
    if (mocked) s.mocked = true;
    s.accuracy = acc;
    if (acc < 0 || acc > GPS.maxAccuracy) return false;
    if (s.lastT !== null && t <= s.lastT) return false;

    const gap = s.lastT === null ? 0 : (t - s.lastT) / 1000;
    const sigma = Math.max(acc, 3);
    let f = s.filter;
    if (!f || gap > GPS.maxGap) {
      f = s.filter = { lat, lng, v: sigma * sigma };
      s.anchor = null;
    } else {
      f.v += gap * GPS.processNoise ** 2;
      const k = f.v / (f.v + sigma * sigma);
      f.lat += k * (lat - f.lat);
      f.lng += k * (lng - f.lng);
      f.v *= 1 - k;
    }

    if (s.startT === null) s.startT = t;
    s.lastT = t;
    s.accepted++;
    if (!inCluj(lat, lng)) s.outside++;
    s.position = [f.lat, f.lng];
    if (plan && plan.length) {
      s.offBy = distanceToPath(f.lat, f.lng, plan);
      if (s.offBy <= GPS.offRoute) s.onRoute++;
    }

    const hasSpeed = Number.isFinite(spd) && spd >= 0;
    if (!s.anchor) {
      s.anchor = { lat: f.lat, lng: f.lng, t };
      s.track.push([f.lat, f.lng]);
      s.speed = hasSpeed ? spd : 0;
      return true;
    }

    const d = meters(s.anchor.lat, s.anchor.lng, f.lat, f.lng);
    const dt = (t - s.anchor.t) / 1000;
    const still = hasSpeed && spd < GPS.stillSpeed;
    if (d >= Math.max(GPS.minStep, acc * 0.5) && !still) {
      const v = d / dt;
      if (v > GPS.maxRunSpeed) s.fastDistance += d;
      else {
        s.distance += d;
        s.track.push([f.lat, f.lng]);
        if (!hasSpeed) s.speed = 0.5 * s.speed + 0.5 * v;
      }
      s.anchor = { lat: f.lat, lng: f.lng, t };
    } else if (still) {
      s.anchor.t = t;
    } else if (!hasSpeed && dt > 8) {
      s.speed = 0;
    }
    if (hasSpeed) s.speed = still ? 0 : 0.6 * s.speed + 0.4 * Math.min(spd, GPS.maxRunSpeed);
    return true;
  }

  function summary() {
    const duration = s.startT === null ? 0 : s.lastT - s.startT;
    return {
      distance: s.distance,
      duration,
      avgKmh: duration > 0 ? (s.distance / (duration / 1000)) * 3.6 : 0,
      speedKmh: s.speed * 3.6,
      onRoutePct: plan && plan.length && s.accepted ? Math.round((100 * s.onRoute) / s.accepted) : null,
    };
  }

  return { add, summary, state: s };
}

/** Teljesítette-e a questet? Ha nem, magyar indoklást ad. */
export function evaluateRun(points, quest, plan, now = Date.now()) {
  const tr = createTracker(plan), s = tr.state;
  const target = quest.distanceM || 200;
  let reach = null; // az a pillanat, amikor először meglett a táv
  for (const p of points) {
    tr.add(p);
    if (!reach && s.distance >= target) reach = { sum: tr.summary(), track: s.track.slice(), lastT: s.lastT };
  }
  let sum = tr.summary(), track = s.track, endT = s.lastT;
  // Ha csak azért lett volna lassú, mert a cél után sétált / elfelejtette leállítani, a célig mért eredmény számít.
  if (quest.minKmh && sum.avgKmh < quest.minKmh && reach && reach.sum.avgKmh >= quest.minKmh)
    ({ sum, track, lastT: endT } = reach);
  const fail = (reason) => ({ ok: false, reason, ...sum, track });

  if (s.accepted < 10) return fail('Túl kevés pontos GPS-adat.');
  if (s.mocked) return fail('Hamis (szimulált) helyadat érzékelve.');
  if (s.outside > s.accepted * 0.02) return fail('Csak Kolozsváron belüli futás számít.');
  if (s.fastDistance > Math.max(200, s.distance * 0.1)) return fail('Túl gyors mozgás (jármű vagy GPS-hiba).');
  if (s.startT < quest.startAt - 60000) return fail('A futás a quest kezdete előtt indult.');
  if (endT > quest.endAt + 30000) return fail('A futás a határidő után ért véget.');
  if (s.lastT > now + 120000) return fail('Hibás időpont a telefonon.');
  if (sum.distance < target) return fail(`Nincs meg a táv: ${Math.floor(sum.distance)} m / ${target} m.`);
  if (quest.minKmh && sum.avgKmh < quest.minKmh)
    return fail(`Lassú volt: ${sum.avgKmh.toFixed(1)} km/h, kell legalább ${quest.minKmh} km/h.`);
  return { ok: true, reason: null, ...sum, track };
}

/** Ritkítás tároláshoz / térképhez */
export function thin(path, minM = 6) {
  const out = [];
  for (const p of path) {
    const q = out[out.length - 1];
    if (!q || meters(q[0], q[1], p[0], p[1]) >= minM) out.push(p);
  }
  if (path.length && out[out.length - 1] !== path[path.length - 1]) out.push(path[path.length - 1]);
  return out.map(([a, b]) => [+a.toFixed(6), +b.toFixed(6)]);
}
