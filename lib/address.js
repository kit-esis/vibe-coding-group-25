const { setTimeout: delay } = require("node:timers/promises");

function formatAddress(result) {
  const a = result.address || {};
  const street = a.road || a.pedestrian || a.square || a.footway || a.path;
  const place = a.city || a.town || a.village || a.municipality;
  const line = [street, a.house_number].filter(Boolean).join(" ");
  const city = [a.postcode, place].filter(Boolean).join(" ");
  return street ? [line, city].filter(Boolean).join(", ") : result.display_name || "";
}

// One shared queue for user-triggered POI lookups, not one limiter per visitor.
function createAddressLookup({
  endpoint = process.env.NOMINATIM_URL || "https://nominatim.openstreetmap.org/reverse",
  request = fetch
} = {}) {
  const cache = new Map();
  const pending = new Map();
  let nextStart = 0;
  let queue = Promise.resolve();

  async function lookup(lat, lng) {
    const wait = nextStart - Date.now();
    if (wait > 1500) throw new Error("Adressdienst pausiert");
    if (wait > 0) await delay(wait);
    const url = new URL(endpoint);
    url.search = new URLSearchParams({
      format: "jsonv2", lat, lon: lng, zoom: 18, addressdetails: 1, "accept-language": "de"
    });
    nextStart = Date.now() + 1100;
    const response = await request(url, {
      headers: { "User-Agent": "StadtApp-Heidelberg/1.0 (+https://github.com/kit-esis/vibe-coding-group-25)" },
      signal: AbortSignal.timeout(4500)
    });
    if (response.status === 429 || response.status === 503) {
      const retry = Number(response.headers.get("retry-after")) || 60;
      nextStart = Date.now() + Math.max(60, retry) * 1000;
    }
    if (!response.ok) throw new Error("Adressdienst nicht verfügbar");
    return formatAddress(await response.json()).slice(0, 500);
  }

  return async function addressForPoi(lat, lng) {
    const key = lat.toFixed(5) + "," + lng.toFixed(5);
    const cached = cache.get(key);
    if (cached && cached.until > Date.now()) return cached.address;
    if (pending.has(key)) return pending.get(key);
    if (pending.size >= 4) throw new Error("Adressdienst ausgelastet");

    const result = queue.then(() => lookup(lat, lng)).then(address => {
      if (cache.size >= 500) cache.delete(cache.keys().next().value);
      cache.set(key, { address, until: Date.now() + 86400000 });
      return address;
    }).finally(() => pending.delete(key));
    pending.set(key, result);
    queue = result.catch(() => {});
    return result;
  };
}

module.exports = { createAddressLookup };
