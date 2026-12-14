const { randomUUID } = require("node:crypto");
const { modes } = require("./routing");

class TourError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function tourIndex(data, id) {
  const index = data.tours.findIndex(tour => tour.id === id);
  if (index < 0) throw new TourError(404, "Diese Tour existiert nicht mehr.");
  return index;
}

function saveTour(data, body, id) {
  const { name, mode, poiIds } = body || {};
  if (typeof name !== "string" || !name.trim() || name.length > 100 || !modes.has(mode)) {
    throw new TourError(400, "Bitte prüfe Name und Fortbewegungsart.");
  }
  if (!Array.isArray(poiIds) || poiIds.length < 2 || new Set(poiIds).size !== poiIds.length) {
    throw new TourError(400, "Wähle mindestens zwei unterschiedliche Orte, jeden nur einmal.");
  }
  const known = new Set(data.pois.map(poi => poi.id));
  if (poiIds.some(key => !known.has(key))) {
    throw new TourError(409, "Ein Ort existiert nicht mehr. Bitte öffne die Touren erneut.");
  }
  const tour = { id: id || randomUUID(), name: name.trim(), mode, poiIds };
  if (id) data.tours[tourIndex(data, id)] = tour;
  else data.tours.push(tour);
  return tour;
}

// Called inside the same store transaction as the POI deletion.
function removeStop(data, id) {
  for (const tour of data.tours) {
    tour.poiIds = tour.poiIds.filter(key => key !== id);
  }
  data.tours = data.tours.filter(tour => tour.poiIds.length >= 2);
}

async function routeTour(data, id, getRoute, signal) {
  const tour = data.tours[tourIndex(data, id)];
  const pois = new Map(data.pois.map(poi => [poi.id, poi]));
  const stops = tour.poiIds.map(key => pois.get(key));
  if (stops.some(stop => !stop)) throw new TourError(409, "Ein Tourstopp fehlt.");
  const result = { geometry: { type: "LineString", coordinates: [] }, distance: 0, duration: 0 };
  // Pass ordered waypoints to OSRM Route, never Trip (which would reorder them).
  // Long routes share a boundary stop between successive requests.
  for (let i = 0; i < stops.length - 1; i += 49) {
    const points = stops.slice(i, i + 50);
    const route = await getRoute(tour.mode, points[0], points.at(-1), signal, points.slice(1, -1));
    if (!route) throw new TourError(422, "Zwischen diesen Stopps wurde kein durchgängiger Weg gefunden.");
    result.distance += route.distance;
    result.duration += route.duration;
    const coordinates = result.geometry.coordinates;
    for (const point of route.geometry.coordinates) coordinates.push(point);
  }
  return result;
}

function registerTours(app, store, getRoute) {
  app.get("/api/tours", (req, res) => {
    res.set("Cache-Control", "no-store").json(store.read().tours);
  });

  app.post("/api/tours", async (req, res) => {
    const tour = await store.update(data => saveTour(data, req.body));
    res.status(201).json(tour);
  });

  app.put("/api/tours/:id", async (req, res) => {
    const tour = await store.update(data => saveTour(data, req.body, req.params.id));
    res.json(tour);
  });

  app.delete("/api/tours/:id", async (req, res) => {
    await store.update(data => data.tours.splice(tourIndex(data, req.params.id), 1));
    res.sendStatus(204);
  });

  app.get("/api/tours/:id/route", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const result = await routeTour(store.read(), req.params.id, getRoute, controller.signal);
      if (!controller.signal.aborted) res.json(result);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof TourError) throw error;
      res.status(503).json({ error: "Tourroute momentan nicht verfügbar. Bitte versuche es erneut." });
    }
  });
}

module.exports = { registerTours, removeStop, TourError };
