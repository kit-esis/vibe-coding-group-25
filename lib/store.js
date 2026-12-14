const fs = require("node:fs/promises");
const path = require("node:path");
const { ensureCategories } = require("./categories");
const { correctHeidelbergPositions } = require("./migrations/heidelberg-positions");

// One app process owns this volume. Commit a complete snapshot before publishing it.
async function openStore(directory) {
  await fs.mkdir(directory, { recursive: true });
  const file = path.join(directory, "app.json");
  const temp = file + ".tmp";

  async function persist(data) {
    await fs.writeFile(temp, JSON.stringify(data, null, 2) + "\n", { flush: true });
    await fs.rename(temp, file);
  }

  let state;
  try {
    state = JSON.parse(await fs.readFile(file, "utf8"));
    if (!Array.isArray(state?.pois)) throw new Error("Ungültige POI-Daten in app.json");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    state = { pois: [] };
  }
  const categoriesChanged = ensureCategories(state);
  const addTours = state.tours === undefined;
  if (addTours) state.tours = [];
  if (!Array.isArray(state.tours)) throw new Error("Ungültige Tourdaten in app.json");
  const positionsChanged = correctHeidelbergPositions(state.pois);
  if (categoriesChanged || addTours || positionsChanged) await persist(state);

  // Serialise read-modify-write cycles, also when the previous operation failed.
  let queue = Promise.resolve();
  function update(change) {
    const operation = queue.then(async () => {
      const next = structuredClone(state);
      const result = change(next);
      await persist(next);
      state = next;
      return result;
    });
    queue = operation.catch(() => {});
    return operation;
  }

  return { read: () => state, update };
}

module.exports = { openStore };
