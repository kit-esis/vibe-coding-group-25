const { setTimeout: delay } = require("node:timers/promises");

function formatAddress(result) {
  const a = result.address || {};
  const street = a.road || a.pedestrian || a.square || a.footway || a.path;
  const place = a.city || a.town || a.village || a.municipality;
  const line = [street, a.house_number].filter(Boolean).join(" ");
  const city = [a.postcode, place].filter(Boolean).join(" ");
  return street ? [line, city].filter(Boolean).join(", ") : result.display_name || "";
}

function cityResults(results) {
  const places = [];
  const seen = new Set();
  for (const result of results) {
    const a = result.address || {};
    const city = a.city || a.town || a.municipality || a.village;
    if (city !== "Heidelberg" || (a.country_code && a.country_code !== "de")) continue;
    const lat = Number(result.lat);
    const lng = Number(result.lon);
    if (!result.lat || !result.lon || !Number.isFinite(lat) || !Number.isFinite(lng) ||
        Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const address = formatAddress(result);
    const title = result.name || address.split(",")[0];
    const key = title + "|" + address;
    if (!title || seen.has(key)) continue;
    seen.add(key);
    places.push({ title, address, lat, lng });
    if (places.length === 6) break;
  }
  return places;
}

// Search and reverse geocoding share the same application-wide queue and cache.
function createGeocoder({
  endpoint = process.env.NOMINATIM_URL || "https://nominatim.openstreetmap.org/reverse",
  searchEndpoint = process.env.NOMINATIM_SEARCH_URL || new URL("search", endpoint),
  request = fetch
} = {}) {
  const cache = new Map();
  const pending = new Map();
  let nextStart = 0;
  let queue = Promise.resolve();

  async function lookup(target, parameters) {
    const wait = nextStart - Date.now();
    if (wait > 1500) throw new Error("Adressdienst pausiert");
    if (wait > 0) await delay(wait);
    const url = new URL(target);
    url.search = new URLSearchParams({
      format: "jsonv2", addressdetails: 1, "accept-language": "de", ...parameters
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
    return response.json();
  }

  async function cachedLookup(key, load) {
    const cached = cache.get(key);
    if (cached && cached.until > Date.now()) return cached.value;
    if (pending.has(key)) return pending.get(key);
    if (pending.size >= 4) throw new Error("Adressdienst ausgelastet");

    const result = queue.then(load).then(value => {
      if (cache.size >= 500) cache.delete(cache.keys().next().value);
      cache.set(key, { value, until: Date.now() + 86400000 });
      return value;
    }).finally(() => pending.delete(key));
    pending.set(key, result);
    queue = result.catch(() => {});
    return result;
  }

  function addressForPoi(lat, lng) {
    const key = "reverse:" + lat.toFixed(5) + "," + lng.toFixed(5);
    return cachedLookup(key, async () =>
      formatAddress(await lookup(endpoint, { lat, lon: lng, zoom: 18 })).slice(0, 500)
    );
  }

  function searchPlaces(query) {
    const term = query.trim().replace(/\s+/g, " ");
    const q = /\bHeidelberg\b/i.test(term) ? term : term + ", Heidelberg";
    return cachedLookup("search:" + q.toLowerCase(), async () =>
      cityResults(await lookup(searchEndpoint, { q, countrycodes: "de", limit: 12 }))
    );
  }

  return { addressForPoi, searchPlaces };
}

module.exports = { createGeocoder };
