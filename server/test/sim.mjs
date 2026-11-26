// Szimulált GPS zajjal – a mérés pontosságának ellenőrzéséhez
export function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
export function simulate({ seconds, speed = 3, noise = 4, seed = 1, shape = 'square', side = 400, t0 = Date.now(), lat0 = 46.7700, lng0 = 23.5800, withSpeed = true }) {
  const r = rng(seed), ky = 111195, kx = ky * Math.cos(lat0 * Math.PI / 180);
  const pts = []; let ex = 0, ey = 0; const rho = 0.85; // GPS hiba időben korrelált
  for (let i = 0; i <= seconds; i++) {
    const d = i * speed; let x, y;
    if (shape === 'line') { x = d; y = 0; }
    else if (shape === 'still') { x = 0; y = 0; }
    else { const u = d % (4 * side), k = Math.floor(u / side), m = u - k * side;
      [x, y] = [[m, 0], [side, m], [side - m, side], [0, side - m]][k]; }
    ex = rho * ex + Math.sqrt(1 - rho * rho) * noise * gauss(r);
    ey = rho * ey + Math.sqrt(1 - rho * rho) * noise * gauss(r);
    const v = shape === 'still' ? Math.abs(gauss(r)) * 0.2 : Math.max(0, speed + gauss(r) * 0.3);
    pts.push([t0 + i * 1000, lat0 + (y + ey) / ky, lng0 + (x + ex) / kx, noise * 1.5, withSpeed ? v : -1, 0]);
  }
  return pts;
}
