(() => {
  const center = [49.409, 8.693];
  const cityZoom = 13;
  const recenter = document.getElementById("recenter");
  const status = document.getElementById("map-status");

  function showStatus(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  if (typeof L === "undefined") {
    showStatus("Die Karte konnte nicht geladen werden. Bitte prüfe deine Internetverbindung und lade die Seite neu.");
    return;
  }

  const map = L.map("map").setView(center, cityZoom);
  map.attributionControl.setPrefix(false);

  const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  });

  let loadedTile = false;
  let failedTile = false;
  tiles.on("tileload", () => {
    loadedTile = true;
    showStatus("");
  });
  tiles.on("tileerror", () => {
    failedTile = true;
  });
  tiles.on("load", () => {
    if (!loadedTile && failedTile) {
      showStatus("Die Kartendaten sind momentan nicht verfügbar.");
    }
  });
  tiles.addTo(map);

  const routing = initRouting(map);
  initPois(map, routing);

  recenter.disabled = false;
  recenter.addEventListener("click", () => {
    routing.hide();
    map.setView(center, cityZoom);
  });

  // Leaflet must recalculate the available map area after viewport changes.
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(document.getElementById("map"));
  }
})();
