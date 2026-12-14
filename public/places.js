function initPlaceSearch(map, markers, categories, { onOpen, onSelect, routing }) {
  const byId = id => document.getElementById(id);
  const panel = byId("places-panel");
  const listButton = byId("list-places");
  const form = byId("place-search");
  const input = byId("place-query");
  const saved = byId("saved-places");
  const addresses = byId("found-addresses");
  const note = byId("search-note");
  let pending;
  let locationPin;
  let loaded = false;

  function normalize(value) {
    return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ß", "ss");
  }

  function cancelRequest() {
    pending?.abort();
    pending = null;
  }

  function close() {
    cancelRequest();
    panel.hidden = true;
    listButton.setAttribute("aria-expanded", "false");
  }

  function clearPin() {
    locationPin?.remove();
    locationPin = null;
  }

  function routeTo(place) {
    close();
    clearPin();
    input.blur();
    routing.start(place);
  }

  function routeButton(place) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "action route-to";
    button.textContent = "Route hierher";
    button.setAttribute("aria-label", "Route hierher: " + place.title);
    button.addEventListener("click", () => routeTo(place));
    return button;
  }

  function jump(place, isPoi) {
    routing.hide();
    close();
    clearPin();
    input.blur();
    map.getContainer().focus();
    const point = [place.lat, place.lng];
    map.setView(point, Math.max(16, map.getZoom()), { animate: false });
    if (isPoi) {
      onSelect(place);
      return;
    }
    const label = document.createElement("strong");
    label.textContent = place.title;
    locationPin = L.circleMarker(point, {
      radius: 9, color: "#fff", weight: 3, fillColor: "#196c59", fillOpacity: 1
    }).addTo(map);
    const popup = document.createElement("div");
    popup.className = "address-popup";
    popup.append(label, routeButton(place));
    locationPin.bindPopup(popup).openPopup();
  }

  function appendResult(list, place, category) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    const copy = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = place.title;
    copy.append(title);
    if (category) {
      button.append(category.icon.cloneNode(true));
      const name = document.createElement("span");
      name.className = "result-category";
      name.textContent = category.name + (category.checkbox.checked ? "" : " · ausgeblendet");
      copy.append(name);
    }
    if (place.address && place.address !== place.title) {
      const address = document.createElement("span");
      address.textContent = place.address;
      copy.append(address);
    }
    button.append(copy);
    button.addEventListener("click", () => jump(place, Boolean(category)));
    item.append(button, routeButton(place));
    list.append(item);
  }

  function showSaved() {
    const words = normalize(input.value.trim()).split(/\s+/);
    const matches = [];
    for (const { poi } of markers.values()) {
      const category = categories.get(poi.category);
      const text = normalize([poi.title, category.name, poi.address, poi.description].join(" "));
      if (words.every(word => text.includes(word))) matches.push(poi);
    }
    matches.sort((a, b) => a.title.localeCompare(b.title, "de"));
    saved.replaceChildren();
    for (const poi of matches) appendResult(saved, poi, categories.get(poi.category));
    byId("poi-count").textContent = String(matches.length);
    byId("poi-note").textContent = !loaded ? "Orte werden geladen …" :
      matches.length ? "" : markers.size ? "Keine passenden Orte." : "Noch keine Orte gespeichert.";
    saved.scrollTop = 0;
  }

  function open() {
    cancelRequest();
    onOpen();
    panel.hidden = false;
    listButton.setAttribute("aria-expanded", "true");
    panel.scrollTop = 0;
    showSaved();
    const term = input.value.trim();
    addresses.replaceChildren();
    byId("address-section").hidden = !term;
    panel.classList.toggle("searching", Boolean(term));
    note.textContent = term.length < 2 ? "Mindestens zwei Zeichen eingeben." :
      "Mit Enter oder der Lupe in Heidelberg suchen.";
  }

  listButton.addEventListener("click", () => {
    if (!panel.hidden && !input.value) return close();
    input.value = "";
    open();
  });
  input.addEventListener("input", open);
  input.addEventListener("focus", () => {
    if (panel.hidden) open();
  });
  byId("close-places").addEventListener("click", () => {
    close();
    listButton.focus();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      close();
      listButton.focus();
    }
  });
  byId("recenter").addEventListener("click", () => {
    close();
    clearPin();
  });
  map.on("click", close);

  // Only an explicit submission sends the query to Nominatim.
  form.addEventListener("submit", async event => {
    event.preventDefault();
    open();
    const query = input.value.trim();
    if (query.length < 2) return;
    input.blur();
    const controller = new AbortController();
    pending = controller;
    note.textContent = "Adressen werden gesucht …";
    try {
      const response = await fetch("/api/places/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Suche fehlgeschlagen");
      const results = await response.json();
      if (controller.signal.aborted) return;
      note.textContent = results.length ? "" : "Keine Treffer in Heidelberg.";
      for (const place of results) appendResult(addresses, place);
    } catch {
      if (!controller.signal.aborted) {
        note.textContent = "Adresssuche nicht verfügbar. Bitte versuche es erneut.";
      }
    }
  });

  listButton.disabled = false;
  input.disabled = false;
  form.querySelector("button").disabled = false;
  return {
    close,
    clearPin,
    routeTo,
    ready() {
      loaded = true;
      if (!panel.hidden) showSaved();
    }
  };
}
