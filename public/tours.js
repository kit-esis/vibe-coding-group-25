function initTours(map, markers, categories, routing, { prepare, syncPois, restore }) {
  const el = id => document.getElementById(id);
  const openButton = el("open-tours");
  const dialog = el("tours-dialog");
  const list = el("tours-list");
  const note = el("tours-note");
  const panel = el("tour-workspace");
  const form = el("tour-form");
  const name = el("tour-name");
  const mode = el("tour-mode");
  const stops = el("tour-stops");
  const error = el("tour-error");
  const save = el("save-tour");
  const pins = L.layerGroup().addTo(map);
  const lines = L.layerGroup().addTo(map);
  const modes = { foot: "Zu Fuß", bike: "Fahrrad", car: "Auto" };
  let current = null;
  let ids = [];
  let editing = false;
  let busy = false;
  let routeRequest;
  let listRequest;

  async function api(path, method = "GET", data, signal) {
    const response = await fetch("/api/tours" + path, {
      method, signal,
      headers: data ? { "Content-Type": "application/json" } : {},
      body: JSON.stringify(data)
    });
    if (response.status === 204) return;
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || "Anfrage fehlgeschlagen.");
    return value;
  }

  function button(text, action, className = "action") {
    const item = document.createElement("button");
    item.type = "button";
    item.className = className;
    item.textContent = text;
    item.addEventListener("click", action);
    return item;
  }

  function meta(tour) {
    return modes[tour.mode] + " · " + tour.poiIds.length + " Stopps";
  }

  function renderList(tours) {
    list.replaceChildren();
    note.textContent = tours.length ? "" : "Noch keine Touren gespeichert.";
    if (markers.size < 2) note.textContent = "Lege zuerst mindestens zwei Orte auf der Karte an.";
    el("new-tour").disabled = markers.size < 2;
    for (const tour of tours) {
      const row = document.createElement("li");
      const select = button(tour.name, () => show(tour, false), "tour-select");
      const info = document.createElement("span");
      info.textContent = meta(tour);
      select.append(info);
      const edit = button("Bearbeiten", () => show(tour, true));
      const remove = button("Löschen", async () => {
        if (busy || !window.confirm("Tour „" + tour.name + "“ wirklich löschen?")) return;
        busy = true;
        list.inert = true;
        el("new-tour").disabled = true;
        try {
          await api("/" + tour.id, "DELETE");
          renderList(tours.filter(item => item.id !== tour.id));
        } catch (err) {
          note.textContent = err.message;
        } finally {
          list.inert = false;
          busy = false;
          el("new-tour").disabled = markers.size < 2;
        }
      }, "action danger");
      row.append(select, edit, remove);
      list.append(row);
    }
  }

  function closeList() {
    listRequest?.abort();
    dialog.close();
  }

  async function openList() {
    if (busy || !leave()) return;
    prepare();
    list.replaceChildren();
    note.textContent = "Touren werden geladen …";
    el("new-tour").disabled = true;
    dialog.showModal();
    const controller = new AbortController();
    listRequest = controller;
    try {
      const [tours, response] = await Promise.all([
        api("", "GET", undefined, controller.signal),
        fetch("/api/pois", { signal: controller.signal, cache: "no-store" })
      ]);
      if (!response.ok) throw new Error("Orte konnten nicht geladen werden.");
      const pois = await response.json();
      if (controller.signal.aborted || !dialog.open) return;
      syncPois(pois);
      renderList(tours);
    } catch {
      if (!controller.signal.aborted) note.textContent = "Touren konnten nicht geladen werden. Öffne das Fenster erneut.";
    }
  }

  function leave(ask = true) {
    if (busy) return false;
    if (panel.hidden) return true;
    if (ask && editing && !window.confirm("Änderungen an der Tour verwerfen?")) return false;
    routeRequest?.abort();
    lines.clearLayers();
    pins.clearLayers();
    current = null;
    editing = false;
    ids = [];
    panel.hidden = true;
    document.body.classList.remove("tour-active");
    restore();
    map.invalidateSize();
    return true;
  }

  function stopPoint(id) {
    const poi = markers.get(id).poi;
    return [poi.lat, poi.lng];
  }

  function fit(bounds = L.latLngBounds(ids.map(stopPoint))) {
    map.invalidateSize();
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16, animate: false });
  }

  function drawPins() {
    pins.clearLayers();
    const numbers = new Map(ids.map((id, i) => [id, i + 1]));
    for (const { poi } of markers.values()) {
      const number = numbers.get(poi.id);
      if (!editing && !number) continue;
      const label = number ? number + ". " + poi.title : poi.title;
      const badge = number ? document.createElement("span") : categories.get(poi.category).icon.cloneNode(true);
      if (number) badge.textContent = number;
      const icon = L.divIcon({
        className: number ? "tour-pin" : "poi-pin", html: badge,
        iconSize: [44, 44], iconAnchor: number ? [22, 22] : [22, 43.5]
      });
      const marker = L.marker(stopPoint(poi.id), { icon, title: label, zIndexOffset: number ? 1000 : 0 });
      marker.addTo(pins);
      marker.getElement().setAttribute("aria-label", label);
      if (editing) {
        marker.on("click", () => {
          if (busy) return;
          if (number) ids.splice(number - 1, 1);
          else ids.push(poi.id);
          renderStops();
          if (!number) stops.lastElementChild?.scrollIntoView({ block: "nearest" });
        });
      } else {
        const popup = document.createElement("div");
        popup.textContent = label + " · " + poi.address;
        marker.bindPopup(popup);
      }
    }
  }

  function renderStops() {
    drawPins();
    stops.replaceChildren();
    save.disabled = ids.length < 2;
    ids.forEach((id, index) => {
      const poi = markers.get(id).poi;
      const item = document.createElement("li");
      const title = button((index + 1) + ". " + poi.title, () => {
        map.setView(stopPoint(id), Math.max(16, map.getZoom()));
      }, "stop-name");
      item.append(title);
      if (editing) {
        for (const [symbol, description, delta] of [["↑", "nach oben", -1], ["↓", "nach unten", 1], ["×", "entfernen", 0]]) {
          const move = button(symbol, () => {
            ids.splice(index, 1);
            if (delta) ids.splice(index + delta, 0, id);
            renderStops();
            stops.children[Math.min(index + delta, ids.length - 1)]?.firstElementChild.focus();
          }, "stop-control");
          move.setAttribute("aria-label", poi.title + " " + description);
          move.disabled = index + delta < 0 || index + delta >= ids.length;
          item.append(move);
        }
      }
      stops.append(item);
    });
  }

  async function drawTour() {
    routeRequest?.abort();
    const controller = new AbortController();
    routeRequest = controller;
    lines.clearLayers();
    error.textContent = "";
    el("retry-tour").hidden = true;
    el("tour-metrics").textContent = "Route wird berechnet …";
    try {
      const result = await api("/" + current.id + "/route", "GET", undefined, controller.signal);
      if (controller.signal.aborted) return;
      const line = routing.drawLine(result, lines);
      el("tour-metrics").textContent = routing.summary(result.distance, result.duration);
      fit(line.getBounds().extend(L.latLngBounds(ids.map(stopPoint))));
    } catch (err) {
      if (controller.signal.aborted) return;
      el("tour-metrics").textContent = "";
      error.textContent = err.message;
      el("retry-tour").hidden = false;
    }
  }

  function show(tour, edit) {
    if (busy) return;
    if (tour?.poiIds.some(id => !markers.has(id))) {
      note.textContent = "Ein Stopp fehlt. Öffne die Touren erneut.";
      return;
    }
    closeList();
    routeRequest?.abort();
    lines.clearLayers();
    for (const { layer } of categories.values()) layer.remove();
    current = tour;
    ids = tour ? [...tour.poiIds] : [];
    editing = edit;
    panel.hidden = false;
    document.body.classList.add("tour-active");
    el("tour-heading").textContent = edit ? (tour ? "Tour bearbeiten" : "Neue Tour") : tour.name;
    for (const id of ["tour-fields", "tour-instruction", "tour-save-actions"]) el(id).hidden = !edit;
    el("tour-overview").hidden = el("tour-view-actions").hidden = edit;
    name.disabled = mode.disabled = !edit;
    name.value = tour?.name || "";
    mode.value = tour?.mode || "foot";
    error.textContent = "";
    renderStops();
    panel.scrollTop = 0;
    if (ids.length) fit();
    else map.invalidateSize();
    if (edit) {
      name.focus({ preventScroll: true });
    } else {
      el("tour-meta").textContent = meta(tour);
      el("close-tour").focus({ preventScroll: true });
      drawTour();
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!editing || busy || ids.length < 2) return;
    if (!name.value.trim()) {
      error.textContent = "Bitte gib einen Namen ein.";
      return;
    }
    busy = true;
    form.inert = true;
    save.disabled = true;
    let saved;
    try {
      saved = await api(current ? "/" + current.id : "", current ? "PUT" : "POST", {
        name: name.value.trim(), mode: mode.value, poiIds: ids
      });
    } catch (err) {
      error.textContent = err.message;
    } finally {
      busy = false;
      form.inert = false;
      save.disabled = false;
    }
    if (saved) show(saved, false);
  });

  openButton.addEventListener("click", openList);
  dialog.addEventListener("cancel", event => {
    if (busy) event.preventDefault();
    else listRequest?.abort();
  });
  el("close-tours").addEventListener("click", () => { if (!busy) closeList(); });
  el("new-tour").addEventListener("click", () => show(null, true));
  el("edit-tour").addEventListener("click", () => show(current, true));
  el("retry-tour").addEventListener("click", drawTour);
  el("close-tour").addEventListener("click", () => leave());
  el("cancel-tour").addEventListener("click", () => leave(false));
  el("hide-tour").addEventListener("click", () => leave(false));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !panel.hidden && !event.defaultPrevented) leave();
  });
  return { ready() { openButton.disabled = false; } };
}
