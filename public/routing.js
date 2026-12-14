function initRouting(map) {
  const panel = document.getElementById("route-panel");
  const title = document.getElementById("route-title");
  const status = document.getElementById("route-status");
  const hideButton = document.getElementById("hide-route");
  const buttons = panel.querySelectorAll("[data-mode]");
  const layers = L.layerGroup().addTo(map);
  let mode = "foot";
  let destination;
  let active;

  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle("route-error", error);
    map.invalidateSize({ pan: false });
  }

  function cancel() {
    active?.abort();
    active = null;
    layers.clearLayers();
  }

  function hide() {
    if (panel.hidden) return;
    cancel();
    panel.hidden = true;
    destination = null;
    title.textContent = "";
    message("");
  }

  function locate() {
    return new Promise((resolve, reject) => {
      if (!window.isSecureContext) {
        reject(new Error("Öffne die App über HTTPS, um deinen Standort zu verwenden."));
        return;
      }
      if (!navigator.geolocation) {
        reject(new Error("Dieser Browser unterstützt keine Standortbestimmung."));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
        error => {
          const messages = {
            1: "Standortzugriff verweigert. Erlaube den Standort in den Website-Einstellungen und wähle das Verkehrsmittel erneut.",
            2: "Standort nicht verfügbar. Prüfe, ob die Ortungsdienste aktiviert sind.",
            3: "Standort nicht rechtzeitig gefunden. Bitte versuche es erneut."
          };
          reject(new Error(messages[error.code] || "Standort konnte nicht bestimmt werden."));
        },
        { enableHighAccuracy: true, maximumAge: 15000, timeout: 12000 }
      );
    });
  }

  function summary(distance, duration) {
    const length = distance < 1000 ? Math.round(distance) + " m" :
      (distance / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " km";
    const minutes = Math.max(1, Math.round(duration / 60));
    const time = minutes < 60 ? minutes + " Min." :
      Math.floor(minutes / 60) + " Std." + (minutes % 60 ? " " + minutes % 60 + " Min." : "");
    return length + " · ca. " + time;
  }

  function drawLine(route, group) {
    // OSRM GeoJSON uses longitude first; Leaflet's polyline uses latitude first.
    const path = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
    const options = { interactive: false, lineCap: "round", lineJoin: "round" };
    L.polyline(path, { ...options, color: "#fff", weight: 9, opacity: 0.9 }).addTo(group);
    return L.polyline(path, { ...options, color: "#245ed1", weight: 5 }).addTo(group);
  }

  function draw(route, start, end) {
    const line = drawLine(route, layers);
    const dot = { color: "#fff", weight: 3, radius: 8, fillOpacity: 1 };
    const origin = [start.lat, start.lng];
    const target = [end.lat, end.lng];
    L.circleMarker(origin, { ...dot, fillColor: "#245ed1" }).bindTooltip("Mein Standort").addTo(layers);
    L.circleMarker(target, { ...dot, fillColor: "#bb4054" }).bindTooltip("Ziel").addTo(layers);
    message(summary(route.distance, route.duration));
    const bounds = line.getBounds().extend(origin).extend(target);
    map.fitBounds(bounds, { paddingTopLeft: [38, 48], paddingBottomRight: [38, 36], maxZoom: 17, animate: false });
  }

  async function calculate() {
    cancel();
    const controller = new AbortController();
    active = controller;
    const { signal } = controller;
    const end = { lat: destination.lat, lng: destination.lng };
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    }
    message("Standort wird ermittelt …");
    let start;
    try {
      start = await locate();
    } catch (error) {
      if (!signal.aborted) message(error.message, true);
      return;
    }
    // A native location prompt cannot be cancelled. Ignore late responses on hide or switch.
    if (signal.aborted) return;
    message("Route wird berechnet …");
    const timer = setTimeout(() => {
      if (signal.aborted) return;
      controller.abort();
      message("Zeitüberschreitung. Bitte wähle das Verkehrsmittel erneut.", true);
    }, 20000);
    try {
      const response = await fetch("/api/route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal,
        body: JSON.stringify({ start, end, mode })
      });
      const result = await response.json();
      if (signal.aborted) return;
      if (!response.ok) {
        message(result.error || "Keine Route verfügbar.", true);
        return;
      }
      draw(result, start, end);
    } catch {
      if (!signal.aborted) {
        layers.clearLayers();
        message("Route konnte nicht geladen werden. Prüfe deine Verbindung und versuche es erneut.", true);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      mode = button.dataset.mode;
      calculate();
    });
  }
  hideButton.addEventListener("click", () => {
    hide();
    map.getContainer().focus();
  });

  return {
    drawLine,
    summary,
    start(place) {
      destination = place;
      title.textContent = "Nach: " + place.title;
      panel.hidden = false;
      calculate();
      hideButton.focus({ preventScroll: true });
    },
    hide,
    updateDestination(poi) {
      if (destination?.id === poi.id) {
        destination = poi;
        title.textContent = "Nach: " + poi.title;
      }
    },
    clearDestination(id) {
      if (destination?.id === id) hide();
    }
  };
}
