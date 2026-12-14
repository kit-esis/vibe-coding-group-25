const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRouter } = require("../lib/routing");

const from = { lat: 49.41, lng: 8.69 };
const to = { lat: 49.42, lng: 8.7 };
const route = {
  geometry: { type: "LineString", coordinates: [[8.69, 49.41], [8.7, 49.42]] },
  distance: 1523,
  duration: 685
};

test("FOSSGIS routing uses three networks, longitude first and OSRM metrics", async () => {
  for (const mode of ["foot", "bike", "car"]) {
    const router = createRouter(async url => {
      assert.equal(url.origin, "https://routing.openstreetmap.de");
      assert.equal(url.pathname, "/routed-" + mode + "/route/v1/driving/8.690000,49.410000;8.700000,49.420000");
      assert.equal(url.searchParams.get("geometries"), "geojson");
      assert.equal(url.searchParams.get("overview"), "full");
      return Response.json({ code: "Ok", routes: [route] });
    });
    assert.deepEqual(await router(mode, from, to, new AbortController().signal), route);
  }
});

test("routing distinguishes missing paths, invalid results and cancellation", async () => {
  for (const code of ["NoRoute", "NoSegment"]) {
    const router = createRouter(async () => Response.json({ code }, { status: 400 }));
    assert.equal(await router("car", from, to, new AbortController().signal), null);
  }
  const broken = createRouter(async () => Response.json({ code: "Ok", routes: [{}] }));
  await assert.rejects(broken("foot", from, to, new AbortController().signal), /Ungültige/);
  const controller = new AbortController();
  controller.abort();
  let requests = 0;
  const cancelled = createRouter(async () => { requests++; });
  await assert.rejects(cancelled("bike", from, to, controller.signal), { name: "AbortError" });
  assert.equal(requests, 0);
});
