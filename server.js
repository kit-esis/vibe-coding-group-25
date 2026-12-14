const express = require("express");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { DEFAULT_CATEGORY } = require("./lib/categories");
const { openStore } = require("./lib/store");
const { registerTours, removeStop, TourError } = require("./lib/tours");
const { createRouter, modes } = require("./lib/routing");
const { createGeocoder } = require("./lib/address");

function validLocation(body) {
  return Number.isFinite(body?.lat) && Math.abs(body.lat) <= 90 &&
    Number.isFinite(body?.lng) && Math.abs(body.lng) <= 180;
}

function readFields(body, categories) {
  const limits = { title: 100, description: 2000, address: 500, author: 80 };
  const fields = {};
  for (const [key, limit] of Object.entries(limits)) {
    const value = body?.[key];
    if (typeof value !== "string" || !value.trim() || value.length > limit) return null;
    fields[key] = value.trim();
  }
  if (body.category !== undefined) {
    if (!categories.some(category => category.id === body.category)) return null;
    fields.category = body.category;
  }
  return fields;
}

function findPoi(data, id) {
  const index = data.pois.findIndex(poi => poi.id === id);
  if (index < 0) throw Object.assign(new Error("Dieser POI existiert nicht mehr."), { status: 404 });
  return index;
}

async function createApp({
  directory = path.join(__dirname, "data"),
  getRoute = createRouter(),
  geocoder = createGeocoder(),
  addressForPoi = geocoder.addressForPoi,
  searchPlaces = geocoder.searchPlaces
} = {}) {
  const store = await openStore(directory);
  const categories = store.read().categories;
  const app = express();
  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "views"));
  app.use(express.static(path.join(__dirname, "public")));

  app.get("/", (req, res) => {
    res.render("index", { title: "StadtApp Heidelberg", categories });
  });

  app.use("/api", express.json({ limit: "24kb" }));

  registerTours(app, store, getRoute);

  app.get("/api/pois", (req, res) => {
    res.set("Cache-Control", "no-store").json(store.read().pois);
  });

  app.post("/api/route", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const { mode, start, end } = req.body || {};
    if (!modes.has(mode) || !validLocation(start) || !validLocation(end)) {
      return res.status(400).json({ error: "Bitte prüfe Start, Ziel und Verkehrsmittel." });
    }
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const route = await getRoute(mode, start, end, controller.signal);
      if (controller.signal.aborted) return;
      if (!route) return res.status(404).json({ error: "Für dieses Verkehrsmittel wurde kein Weg gefunden." });
      res.json(route);
    } catch {
      if (!controller.signal.aborted) {
        res.status(503).json({ error: "Routenberechnung momentan nicht möglich. Bitte versuche es erneut." });
      }
    }
  });

  app.post("/api/places/search", async (req, res) => {
    const query = req.body?.query;
    if (typeof query !== "string" || query.trim().length < 2 || query.length > 160) {
      return res.status(400).json({ error: "Bitte gib 2 bis 160 Zeichen ein." });
    }
    try {
      res.json(await searchPlaces(query.trim()));
    } catch {
      res.status(503).json({ error: "Adresssuche momentan nicht verfügbar." });
    }
  });

  app.post("/api/pois/address", async (req, res) => {
    if (!validLocation(req.body)) return res.status(400).json({ error: "Ungültiger Standort." });
    try {
      const address = await addressForPoi(req.body.lat, req.body.lng);
      res.json({ address });
    } catch {
      res.status(503).json({ error: "Adresse momentan nicht verfügbar." });
    }
  });

  app.post("/api/pois", async (req, res) => {
    const fields = readFields(req.body, categories);
    if (!fields || !validLocation(req.body)) {
      return res.status(400).json({ error: "Bitte prüfe alle Felder und den Standort." });
    }
    const poi = { id: randomUUID(), lat: req.body.lat, lng: req.body.lng, category: DEFAULT_CATEGORY, ...fields };
    await store.update(data => data.pois.push(poi));
    res.status(201).json(poi);
  });

  app.put("/api/pois/:id", async (req, res) => {
    const fields = readFields(req.body, categories);
    if (!fields) return res.status(400).json({ error: "Bitte prüfe alle Felder." });
    const updated = await store.update(data => {
      const poi = data.pois[findPoi(data, req.params.id)];
      return Object.assign(poi, fields);
    });
    res.json(updated);
  });

  app.delete("/api/pois/:id", async (req, res) => {
    await store.update(data => {
      data.pois.splice(findPoi(data, req.params.id), 1);
      removeStop(data, req.params.id);
    });
    res.sendStatus(204);
  });

  app.use("/api", (err, req, res, next) => {
    if (err instanceof TourError) return res.status(err.status).json({ error: err.message });
    if (err.status === 404) return res.status(404).json({ error: "Dieser POI existiert nicht mehr." });
    if (err.status === 400 || err.status === 413) {
      return res.status(err.status).json({ error: "Ungültige oder zu große Eingabe." });
    }
    console.error("Fehler beim Speichern:", err);
    res.status(500).json({ error: "Speichern fehlgeschlagen. Bitte versuche es erneut." });
  });
  return app;
}

if (require.main === module) {
  createApp().then(app => {
    app.listen(3000, "0.0.0.0", () => console.log("Server läuft auf Port 3000"));
  }).catch(error => {
    console.error("App-Daten konnten nicht geöffnet werden:", error);
    process.exitCode = 1;
  });
}

module.exports = { createApp };
