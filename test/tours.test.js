const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { createApp } = require("../server");
const { openStore } = require("../lib/store");
const { createRouter } = require("../lib/routing");

test("tour API: validate, reorder, persist, route, delete and remove missing stops", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "stadtapp-tours-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const pois = ["a", "b", "c"].map((id, i) => ({
    id, title: id, lat: 49.41, lng: 8.68 + i / 100, category: "park"
  }));
  await fs.writeFile(path.join(directory, "app.json"), JSON.stringify({ pois, settings: { lang: "de" } }));
  let requestUrl;
  const getRoute = createRouter(async url => {
    requestUrl = url;
    return Response.json({ code: "Ok", routes: [{
      geometry: { type: "LineString", coordinates: [[8.7, 49.41], [8.68, 49.41], [8.69, 49.41]] },
      distance: 2735, duration: 655
    }] });
  });
  const app = await createApp({ directory, getRoute });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  const call = (url, method = "GET", data) => fetch(base + "/api/" + url, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
  });
  const tours = () => call("tours").then(res => res.json());
  const create = data => call("tours", "POST", data);
  assert.match(await (await fetch(base + "/")).text(), /id="open-tours"/);
  assert.deepEqual(await tours(), []);
  const tour = { name: "Rundgang", mode: "foot", poiIds: ["a", "b", "c"] };
  for (const bad of [{ name: " " }, { mode: "plane" }, { poiIds: ["a"] }, { poiIds: ["a", "a"] }]) {
    assert.equal((await create({ ...tour, ...bad })).status, 400);
  }
  assert.equal((await create({ ...tour, poiIds: ["a", "absent"] })).status, 409);
  const added = await create(tour);
  assert.equal(added.status, 201);
  const { id } = await added.json();
  const url = "tours/" + id;
  const changed = { id, name: "Radweg", mode: "bike", poiIds: ["c", "a", "b"] };
  assert.deepEqual(await (await call(url, "PUT", changed)).json(), changed);
  assert.deepEqual((await openStore(directory)).read().tours, [changed]);
  const route = await (await call(url + "/route")).json();
  assert.equal(requestUrl.pathname, "/routed-bike/route/v1/driving/8.700000,49.410000;8.680000,49.410000;8.690000,49.410000");
  assert.equal(route.distance, 2735);
  assert.equal(route.duration, 655);
  await create({ ...tour, poiIds: ["b", "a"] });
  assert.equal((await call("pois/a", "DELETE")).status, 204);
  assert.deepEqual(await tours(), [{ ...changed, poiIds: ["c", "b"] }]);
  assert.equal((await call(url, "DELETE")).status, 204);
  assert.equal((await call(url, "DELETE")).status, 404);
  const snapshot = (await openStore(directory)).read();
  assert.deepEqual(snapshot.tours, []);
  assert.deepEqual(snapshot.pois.map(p => p.id), ["b", "c"]);
  assert.equal(snapshot.settings.lang, "de");
});
