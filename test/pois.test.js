const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { createApp } = require("../server");
const { openStore } = require("../lib/store");
const { createGeocoder } = require("../lib/address");

async function scratch(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "stadtapp-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

const example = {
  title: "Testort", description: "Am Fluss", address: "Testweg 3",
  author: "Test", category: "park", lat: 49.41, lng: 8.69
};

test("POI API: create, edit, reopen, delete and reject invalid input", async t => {
  const directory = await scratch(t);
  const app = await createApp({
    directory,
    getRoute: async (mode, start, end) => {
      if (mode === "bike") return null;
      if (mode === "car") throw new Error("Offline");
      return { distance: 100, duration: 90, geometry: {
        type: "LineString", coordinates: [[start.lng, start.lat], [end.lng, end.lat]]
      } };
    },
    searchPlaces: async query => {
      if (query === "offline") throw new Error("Offline");
      return [{ title: query, lat: example.lat, lng: example.lng }];
    },
    addressForPoi: async (lat, lng) => {
      if (lat === 0) throw new Error("Offline");
      return lat === example.lat && lng === example.lng ? example.address : "";
    }
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  const api = (suffix = "", method = "GET", data) => fetch(base + "/api/pois" + suffix, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
  });

  const html = await (await fetch(base + "/")).text();
  assert.match(html, /Neuer POI/);
  assert.match(html, /Route hierher/);
  const route = (mode, start = { lat: 49.4, lng: 8.68 }) => fetch(base + "/api/route", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, start, end: { lat: 49.41, lng: 8.69 } })
  });
  assert.equal((await route("train")).status, 400);
  assert.equal((await route("foot", { lat: 91, lng: 2 })).status, 400);
  assert.equal((await route("bike")).status, 404);
  assert.equal((await route("car")).status, 503);
  const walking = await route("foot");
  assert.equal(walking.headers.get("cache-control"), "no-store");
  assert.equal((await walking.json()).duration, 90);
  assert.match(html, /Meine Orte/);
  assert.match(html, /id="place-query"/);
  const search = query => fetch(base + "/api/places/search", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query })
  });
  assert.equal((await search(" ")).status, 400);
  assert.equal((await search("offline")).status, 503);
  assert.equal((await (await search(" Testplatz ")).json())[0].title, "Testplatz");
  assert.match(html, /id="filter-button"/);
  assert.match(html, /<select name="category"/);
  assert.match(html, /<option value="cafe">☕ Café<\/option>/);
  assert.equal((await fetch(base + "/data/app.json")).status, 404);
  assert.deepEqual(await (await api()).json(), []);
  const address = await api("/address", "POST", { lat: example.lat, lng: example.lng });
  assert.equal((await address.json()).address, example.address);
  assert.equal((await api("/address", "POST", { lat: 0, lng: 0 })).status, 503);
  assert.equal((await api("/address", "POST", { lat: 100, lng: 0 })).status, 400);
  for (const bad of [{ category: "unknown" }, { category: null }, { lat: null }, { lng: 181 }, { author: " " }, { title: "x".repeat(101) }]) {
    assert.equal((await api("", "POST", { ...example, ...bad })).status, 400);
  }

  const created = await api("", "POST", { ...example, id: "ignored" });
  assert.equal(created.status, 201);
  const poi = await created.json();
  assert.ok(poi.id && poi.id !== "ignored");
  assert.deepEqual(await (await api()).json(), [{ ...example, id: poi.id }]);
  const suffix = "/" + poi.id;
  assert.equal((await api(suffix, "PUT", { ...poi, category: "invalid" })).status, 400);
  const edited = { ...poi, category: "cafe", address: "Manuell geändert", title: "Neuer Titel" };
  assert.deepEqual(await (await api(suffix, "PUT", edited)).json(), edited);
  assert.deepEqual((await openStore(directory)).read().pois, [edited]);
  const { category, ...legacyFields } = edited;
  assert.deepEqual(await (await api(suffix, "PUT", legacyFields)).json(), edited);
  assert.equal((await api(suffix, "DELETE")).status, 204);
  assert.equal((await api(suffix, "DELETE")).status, 404);
  assert.equal((await api(suffix, "PUT", edited)).status, 404);
  assert.deepEqual((await openStore(directory)).read().pois, []);
});

test("old POIs get a persistent fallback without altering existing assignments or other data", async t => {
  const directory = await scratch(t);
  const file = path.join(directory, "app.json");
  const { category, ...legacy } = example;
  const previous = {
    settings: { city: "Heidelberg" },
    pois: [{ id: "1", ...legacy }, { id: "2", ...example }]
  };
  await fs.writeFile(file, JSON.stringify(previous));
  await openStore(directory);
  const saved = JSON.parse(await fs.readFile(file, "utf8"));
  assert.deepEqual(saved.settings, previous.settings);
  assert.deepEqual(saved.pois, [{ ...previous.pois[0], category: "other" }, previous.pois[1]]);
  assert.deepEqual((await openStore(directory)).read(), saved);
  const ids = new Set(saved.categories.map(item => item.id));
  for (const id of ["sight", "park", "restaurant", "cafe", "culture", "education", "other"]) {
    assert.ok(ids.has(id));
  }
  for (const item of saved.categories) {
    assert.ok(item.name && item.icon);
    assert.match(item.color, /^#[0-9a-f]{6}$/i);
  }
});

test("store preserves other data and rejects corrupt files", async t => {
  const directory = await scratch(t);
  const store = await openStore(directory);
  await store.update(data => { data.settings = { city: "Heidelberg" }; });
  await Promise.all([1, 2, 3].map(id => store.update(data => data.pois.push({ id }))));
  const snapshot = (await openStore(directory)).read();
  assert.deepEqual(snapshot.pois.map(p => p.id), [1, 2, 3]);
  assert.equal(snapshot.settings.city, "Heidelberg");
  const file = path.join(directory, "app.json");
  await fs.writeFile(file, "invalid");
  await assert.rejects(openStore(directory));
  assert.equal(await fs.readFile(file, "utf8"), "invalid");
});

test("address lookup combines duplicates and formats a German address without a live call", async () => {
  let calls = 0;
  const { addressForPoi: lookup } = createGeocoder({
    endpoint: "https://example.invalid/reverse",
    request: async (url, options) => {
      calls++;
      assert.equal(url.searchParams.get("lon"), "8.69");
      assert.match(options.headers["User-Agent"], /StadtApp/);
      return Response.json({ address: {
        road: "Testweg", house_number: "3", postcode: "69117", city: "Heidelberg"
      } });
    }
  });
  const query = () => lookup(example.lat, example.lng);
  const [a, b] = await Promise.all([query(), query()]);
  assert.equal(a, "Testweg 3, 69117 Heidelberg");
  assert.equal(b, a);
  assert.equal(await query(), a);
  assert.equal(calls, 1);
});

test("place search limits results to Heidelberg and shares cached requests", async () => {
  let calls = 0;
  const { searchPlaces } = createGeocoder({
    searchEndpoint: "https://example.invalid/search",
    request: async url => {
      calls++;
      assert.equal(url.searchParams.get("q"), "Testplatz, Heidelberg");
      assert.equal(url.searchParams.get("countrycodes"), "de");
      const hit = { name: "Testplatz", address: { city: "Heidelberg", road: "Testweg" },
        lat: "49.41", lon: "8.69" };
      return Response.json([hit, hit, { ...hit, address: { city: "Mannheim" } }, { ...hit, lat: "bad" }]);
    }
  });
  const result = await searchPlaces("Testplatz");
  assert.deepEqual(result, [{ title: "Testplatz", address: "Testweg, Heidelberg", lat: 49.41, lng: 8.69 }]);
  assert.deepEqual(await searchPlaces(" testplatz "), result);
  assert.equal(calls, 1);
});
