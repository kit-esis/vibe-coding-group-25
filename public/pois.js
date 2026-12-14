function initPois(map) {
  const byId = id => document.getElementById(id);
  const addButton = byId("new-poi");
  const editor = byId("poi-editor");
  const details = byId("poi-details");
  const form = byId("poi-form");
  const address = form.elements.namedItem("address");
  const hint = byId("address-hint");
  const fields = ["title", "description", "address", "author"];
  const markers = new Map();
  const pin = L.divIcon({
    className: "poi-pin",
    iconSize: [44, 44],
    iconAnchor: [22, 42]
  });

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

  function showDetails(poi) {
    setPicking(false);
    selected = poi;
    for (const field of fields) byId("poi-" + field).textContent = poi[field];
    byId("delete-error").textContent = "";
    details.showModal();
  }

  function putMarker(poi) {
    markers.get(poi.id)?.remove();
    const marker = L.marker([poi.lat, poi.lng], { icon: pin, title: poi.title });
    marker.on("click", () => showDetails(poi)).addTo(map);
    marker.getElement().setAttribute("aria-label", poi.title);
    markers.set(poi.id, marker);
  }

  async function loadPois() {
    byId("load-error").hidden = true;
    try {
      const pois = await api("");
      for (const poi of pois) putMarker(poi);
      addButton.disabled = false;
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
    editor.showModal();
    if (!poi.id) suggestAddress(poi);
  }

  function pick(latlng) {
    setPicking(false);
    const { lat, lng } = latlng.wrap();
    openEditor({ lat, lng });
  }

  addButton.addEventListener("click", () => setPicking(!picking));
  byId("cancel-pick").addEventListener("click", () => setPicking(false));
  map.on("click", event => {
    if (picking) pick(event.latlng);
  });
  document.addEventListener("keydown", event => {
    if (!picking) return;
    if (event.key === "Escape") setPicking(false);
    if (event.key === "Enter" && event.target === map.getContainer()) {
      event.preventDefault();
      pick(map.getCenter());
    }
  });

  address.addEventListener("input", stopLookup);
  editor.addEventListener("close", stopLookup);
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
    for (const control of dialog.querySelectorAll("button, input, textarea")) {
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
      putMarker(poi);
      editor.close();
    } catch (error) {
      byId("save-error").textContent = error.message || "Speichern fehlgeschlagen.";
    } finally {
      setBusy(editor, false);
    }
  });

  byId("delete-poi").addEventListener("click", async () => {
    if (busy || !window.confirm("Diesen POI wirklich löschen?")) return;
    setBusy(details, true);
    try {
      await api("/" + selected.id, "DELETE");
      markers.get(selected.id).remove();
      markers.delete(selected.id);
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
