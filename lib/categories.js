const DEFAULT_CATEGORY = "other";

const initialCategories = [
  { id: "sight", name: "Sehenswürdigkeit", color: "#bc3954", icon: "🏰" },
  { id: "park", name: "Park", color: "#237345", icon: "🌳" },
  { id: "restaurant", name: "Restaurant", color: "#cb550e", icon: "🍴" },
  { id: "cafe", name: "Café", color: "#875339", icon: "☕" },
  { id: "culture", name: "Kultur", color: "#8448b8", icon: "🎭" },
  { id: "education", name: "Bildung", color: "#295fb5", icon: "🎓" },
  { id: DEFAULT_CATEGORY, name: "Sonstiges", color: "#526373", icon: "📍" }
];

// Upgrade older volumes once, keeping the IDs and all other application data.
function ensureCategories(data) {
  let changed = false;
  if (data.categories === undefined) {
    data.categories = structuredClone(initialCategories);
    changed = true;
  }
  const ids = new Set(data.categories.map(category => category.id));
  if (!ids.has(DEFAULT_CATEGORY)) throw new Error("Standardkategorie fehlt in app.json");
  for (const poi of data.pois) {
    if (!ids.has(poi.category)) {
      poi.category = DEFAULT_CATEGORY;
      changed = true;
    }
  }
  return changed;
}

module.exports = { DEFAULT_CATEGORY, ensureCategories };
