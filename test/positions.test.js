const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { openStore } = require("../lib/store");
const { correctHeidelbergPositions } = require("../lib/migrations/heidelberg-positions");

test("correct only original POIs; keep tour links, manual edits and unrelated data", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "stadtapp-positions-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const db = await openStore(dir);
  const old = {
    id: "ddb0c7bc-c552-4d5b-a419-33778a08b91f", title: "Kurpfälzisches Museum",
    category: "culture", lat: 49.41095, lng: 8.69974
  };
  const duplicate = { ...old, id: "another-poi" };
  const moved = {
    id: "665a1ddc-fdf4-4e99-8be8-d1a8303d52fd", title: "Schnitzelbank",
    category: "restaurant", lat: 49.41093, lng: 8.70233
  };
  await db.update(data => {
    data.pois = [duplicate, old, moved];
    data.tours = [{ id: "tour", name: "Test", mode: "foot", poiIds: [old.id, moved.id] }];
    data.settings = { city: "Heidelberg" };
  });
  const expected = structuredClone(db.read());
  expected.pois[1] = { ...old, lat: 49.411342, lng: 8.7029391 };
  const updated = await openStore(dir);
  assert.deepEqual(updated.read(), expected);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir, "app.json"), "utf8")), expected);
  assert.equal(correctHeidelbergPositions(updated.read().pois), false);
  assert.deepEqual((await openStore(dir)).read(), expected);
  assert.equal(correctHeidelbergPositions([]), false);
});
