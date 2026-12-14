function initPois(map, routing) {
  const byId = id => document.getElementById(id);
  const addButton = byId("new-poi");
  const editor = byId("poi-editor");
  const details = byId("poi-details");
  const form = byId("poi-form");
  const address = form.elements.namedItem("address");
  const hint = byId("address-hint");
  const fields = ["title", "description", "address", "author"];
  const markers = new Map();
  const categorySelect = form.elements.namedItem("category");
  const filter = byId("filter-button");
  const panel = byId("filter-panel");
  const categories = new Map();

  // Each category owns a Leaflet layer, including while its markers are hidden.
  for (const row of panel.querySelectorAll(".filter-row")) {
    const checkbox = row.querySelector("input");
    categories.set(checkbox.value, {
      checkbox,
      icon: row.querySelector(".category-icon"),
      name: row.querySelector(".category-name").textContent,
      layer: L.layerGroup()
    });
    checkbox.addEventListener("change", applyFilter);
  }

  function applyFilter() {
    let count = 0;
    for (const { checkbox, layer } of categories.values()) {
      if (checkbox.checked) {
        layer.addTo(map);
        count++;
      } else {
        layer.remove();
      }
    }
    const limited = count < categories.size;
    filter.classList.toggle("filtered", limited);
    filter.setAttribute("aria-label", "Filter: " + count + " von " + categories.size + " Kategorien sichtbar");
    byId("reset-filter").disabled = !limited;
  }

  function toggleFilter(open) {
    panel.hidden = !open;
    filter.setAttribute("aria-expanded", String(open));
    if (open) {
      places.close();
      setPicking(false);
    }
  }

  filter.addEventListener("click", () => toggleFilter(panel.hidden));
  byId("reset-filter").addEventListener("click", () => {
    for (const { checkbox } of categories.values()) checkbox.checked = true;
    applyFilter();
  });
  byId("filter-done").addEventListener("click", () => {
    toggleFilter(false);
    filter.focus();
  });
  function closeOutside(event) {
    if (!panel.hidden && !byId("filter-menu").contains(event.target)) toggleFilter(false);
  }
  document.addEventListener("pointerdown", closeOutside);
  document.addEventListener("focusin", closeOutside);
  applyFilter();

  function categoryHint() {
    const category = categories.get(categorySelect.value);
    byId("category-hint").textContent = category && !category.checkbox.checked
      ? "Diese Kategorie ist im Kartenfilter ausgeblendet." : "";
  }
  categorySelect.addEventListener("change", categoryHint);

  let picking = false;
  let selected = null;
  let draft = null;
  let lookup = null;
  let busy = false;

  async function api(path, method = "GET", data, signal) {
    const response = await fetch("/api/pois" + path, {
      method,
      signal,
      headers: data ? { "Content-Type": "application/json" } : {},
      body: JSON.stringify(data)
    });
    if (response.status === 204) return;
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  }

  function setPicking(active) {
    picking = active;
    addButton.setAttribute("aria-pressed", String(active));
    byId("pick-tip").hidden = !active;
    map.getContainer().classList.toggle("picking", active);
    if (active) map.getContainer().focus();
  }

  const places = initPlaceSearch(map, markers, categories, {
    routing,
    onOpen() {
      toggleFilter(false);
      setPicking(false);
    },
    onSelect(poi) {
      const category = categories.get(poi.category);
      if (!category.checkbox.checked) {
        category.checkbox.checked = true;
        applyFilter();
      }
      showDetails(poi, true);
    }
  });

  const tours = initTours(map, markers, categories, routing, {
    prepare() {
      toggleFilter(false);
      places.close();
      places.clearPin();
      setPicking(false);
      routing.hide();
    },
    syncPois,
    restore: applyFilter
  });

  function showDetails(poi, fromList = false) {
    places.close();
    details.classList.toggle("from-list", fromList);
    setPicking(false);
    selected = poi;
    for (const field of fields) byId("poi-" + field).textContent = poi[field];
    const category = categories.get(poi.category);
    byId("poi-category").replaceChildren(category.icon.cloneNode(true), category.name);
    byId("delete-error").textContent = "";
    details.showModal();
    if (fromList && window.matchMedia("(max-width: 860px)").matches) {
      map.panBy([0, Math.round(details.offsetHeight / 2)], { animate: false });
    }
  }

  function removeMarker(id) {
    const entry = markers.get(id);
    if (!entry) return;
    entry.layer.removeLayer(entry.marker);
    markers.delete(id);
  }

  function putMarker(poi) {
    removeMarker(poi.id);
    const { layer, icon, name } = categories.get(poi.category);
    const pin = L.divIcon({
      className: "poi-pin",
      html: icon.cloneNode(true),
      iconSize: [44, 44],
      iconAnchor: [22, 43.5]
    });
    const label = poi.title + " · " + name;
    const marker = L.marker([poi.lat, poi.lng], { icon: pin, title: label });
    marker.on("click", () => showDetails(poi));
    marker.on("add", () => marker.getElement().setAttribute("aria-label", label));
    layer.addLayer(marker);
    markers.set(poi.id, { layer, marker, poi });
  }

  function syncPois(pois) {
    const ids = new Set(pois.map(poi => poi.id));
    for (const id of markers.keys()) {
      if (!ids.has(id)) removeMarker(id);
    }
    for (const poi of pois) putMarker(poi);
    places.ready();
  }

  async function loadPois() {
    byId("load-error").hidden = true;
    try {
      const pois = await api("");
      syncPois(pois);
      tours.ready();
      addButton.disabled = false;
      filter.disabled = false;
    } catch {
      byId("load-error").hidden = false;
    }
  }

  function stopLookup() {
    lookup?.abort();
    lookup = null;
    hint.textContent = "";
  }

  async function suggestAddress({ lat, lng }) {
    const controller = new AbortController();
    lookup = controller;
    hint.textContent = "Adresse wird gesucht …";
    try {
      const result = await api("/address", "POST", { lat, lng }, controller.signal);
      if (controller.signal.aborted || address.value) return;
      if (!result.address) throw new Error("Keine Adresse");
      address.value = result.address;
      hint.textContent = "Vorschlag von OpenStreetMap · Bitte prüfen.";
    } catch {
      if (!controller.signal.aborted) hint.textContent = "Adresse bitte selbst eintragen.";
    }
  }

  function openEditor(poi) {
    stopLookup();
    draft = poi;
    byId("editor-heading").textContent = poi.id ? "POI bearbeiten" : "Neuer POI";
    byId("save-error").textContent = "";
    for (const key of fields) form.elements.namedItem(key).value = poi[key] || "";
    categorySelect.value = poi.category || "";
    categoryHint();
    editor.showModal();
    if (!poi.id) suggestAddress(poi);
  }

  function pick(latlng) {
    setPicking(false);
    const { lat, lng } = latlng.wrap();
    openEditor({ lat, lng });
  }

  addButton.addEventListener("click", () => {
    places.close();
    routing.hide();
    setPicking(!picking);
  });
  byId("cancel-pick").addEventListener("click", () => setPicking(false));
  map.on("click", event => {
    if (picking) pick(event.latlng);
  });
  document.addEventListener("keydown", event => {
    if (!panel.hidden && event.key === "Escape") {
      toggleFilter(false);
      filter.focus();
      return;
    }
    if (!picking) return;
    if (event.key === "Escape") setPicking(false);
    if (event.key === "Enter" && event.target === map.getContainer()) {
      event.preventDefault();
      pick(map.getCenter());
    }
  });

  address.addEventListener("input", stopLookup);
  editor.addEventListener("close", stopLookup);
  byId("route-poi").addEventListener("click", () => {
    details.close();
    places.routeTo(selected);
  });

  byId("edit-poi").addEventListener("click", () => {
    details.close();
    openEditor(selected);
  });

  for (const dialog of [details, editor]) {
    dialog.addEventListener("cancel", event => {
      if (busy) event.preventDefault();
    });
    for (const button of dialog.querySelectorAll("[data-close]")) {
      button.addEventListener("click", () => dialog.close());
    }
  }

  function setBusy(dialog, active) {
    busy = active;
    for (const control of dialog.querySelectorAll("button, input, textarea, select")) {
      control.disabled = active;
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(form));
    for (const field of fields) {
      if (!data[field].trim()) {
        byId("save-error").textContent = "Bitte fülle alle Felder aus.";
        form.elements.namedItem(field).focus();
        return;
      }
    }
    const { id, lat, lng } = draft;
    stopLookup();
    setBusy(editor, true);
    byId("save-error").textContent = "";
    try {
      const poi = id
        ? await api("/" + id, "PUT", data)
        : await api("", "POST", { ...data, lat, lng });
      routing.updateDestination(poi);
      putMarker(poi);
      editor.close();
    } catch (error) {
      byId("save-error").textContent = error.message || "Speichern fehlgeschlagen.";
    } finally {
      setBusy(editor, false);
    }
  });

  byId("delete-poi").addEventListener("click", async () => {
    if (busy || !window.confirm("Diesen POI löschen und aus allen Touren entfernen? Touren mit weniger als zwei verbleibenden Stopps werden ebenfalls gelöscht.")) return;
    setBusy(details, true);
    try {
      await api("/" + selected.id, "DELETE");
      routing.clearDestination(selected.id);
      removeMarker(selected.id);
      details.close();
    } catch (error) {
      byId("delete-error").textContent = error.message || "Löschen fehlgeschlagen.";
    } finally {
      setBusy(details, false);
    }
  });

  byId("retry-pois").addEventListener("click", loadPois);
  loadPois();
}
