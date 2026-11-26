// Gyalogos útvonal az utcákon (OpenStreetMap / FOSSGIS ingyenes szerver, max. 1 kérés/mp).
let queue = Promise.resolve();

export function walkingRoute(waypoints) {
  const job = queue.then(async () => {
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const coords = waypoints.map(([lat, lng]) => `${lng},${lat}`).join(';');
      const res = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/driving/${coords}?overview=full&geometries=geojson`,
        { signal: ctrl.signal });
      const data = await res.json();
      if (data.code !== 'Ok') throw new Error(data.code);
      return { path: data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]), straight: false };
    } catch {
      return { path: waypoints, straight: true };
    } finally { clearTimeout(timer); }
  });
  queue = job.then(() => new Promise((r) => setTimeout(r, 1100)));
  return job;
}
