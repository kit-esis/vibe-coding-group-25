const { setTimeout: delay } = require("node:timers/promises");

const modes = new Set(["foot", "bike", "car"]);

function coordinate(point) {
  return point.lng.toFixed(6) + "," + point.lat.toFixed(6);
}

// The FOSSGIS deployment selects the actual network with routed-foot/bike/car.
function routeUrl(mode, start, end, via) {
  if (!modes.has(mode)) throw new Error("Unbekanntes Verkehrsmittel");
  const url = new URL("https://routing.openstreetmap.de/routed-" + mode +
    "/route/v1/driving/" + [start, ...via, end].map(coordinate).join(";"));
  url.search = new URLSearchParams({
    overview: "full", geometries: "geojson", alternatives: "false", steps: "false"
  });
  return url;
}

function readRoute(data) {
  if (data.code === "NoRoute" || data.code === "NoSegment") return null;
  const route = data.routes?.[0];
  const points = route?.geometry?.coordinates;
  if (data.code !== "Ok" || route?.geometry?.type !== "LineString" ||
      !Array.isArray(points) || points.length < 2 ||
      !points.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
        Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90) ||
      !Number.isFinite(route.distance) || route.distance < 0 ||
      !Number.isFinite(route.duration) || route.duration < 0) {
    throw new Error("Ungültige Routing-Antwort");
  }
  return { geometry: route.geometry, distance: route.distance, duration: route.duration };
}

function createRouter(request = fetch) {
  // One queue per server, not per visitor. Locations are never written to app.json.
  let queue = Promise.resolve();
  let nextStart = 0;
  let pending = 0;

  return async function getRoute(mode, start, end, signal, via = []) {
    if (pending >= 5) throw new Error("Routing ausgelastet");
    pending++;
    const task = queue.then(async () => {
      signal.throwIfAborted();
      const wait = nextStart - Date.now();
      if (wait > 1500) throw new Error("Routing pausiert");
      if (wait > 0) await delay(wait, undefined, { signal });
      signal.throwIfAborted();
      const url = routeUrl(mode, start, end, via);
      nextStart = Date.now() + 1100;
      const response = await request(url, {
        headers: { "User-Agent": "StadtApp-Heidelberg/1.0 (+https://github.com/kit-esis/vibe-coding-group-25)" },
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
        redirect: "error"
      });
      if (response.status === 429 || response.status === 503) {
        nextStart = Date.now() + Math.max(60, Number(response.headers.get("retry-after")) || 60) * 1000;
      }
      if (!response.ok && response.status !== 400) throw new Error("Routing nicht verfügbar");
      return readRoute(await response.json());
    }).finally(() => { pending--; });
    queue = task.catch(() => {});
    return task;
  };
}

module.exports = { createRouter, modes };
