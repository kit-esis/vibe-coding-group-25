// Each entry refers to one existing POI, not every POI with the same name.
// Only replace the pair we reviewed. Never re-create a deleted POI or move
// another record after a user has corrected its location.
const positions = new Map([
  // Heidelberger Schloss
  ["31afdcf2-ad3c-40e2-bc25-5badec328853", { from: [49.41054, 8.71531], to: [49.4106196, 8.7153092] }],
  // Alte Brücke
  ["b6912de4-534b-41f7-aa35-e9604622a6b0", { from: [49.41378, 8.70999], to: [49.4145665, 8.7095062] }],
  // Philosophenweg – Aussichtspunkt über der Altstadt
  ["109ce923-239c-4af8-8293-6da02ee367d7", { from: [49.41626, 8.70531], to: [49.4164567, 8.7046604] }],
  // Marktplatz mit Heiliggeistkirche – Platz, nicht Kirchengebäude
  ["f46af5b3-f275-4d3a-bef6-1c50cc124625", { from: [49.4121, 8.71048], to: [49.4121608, 8.7104722] }],
  // Universitätsbibliothek
  ["d3bbb01f-aa54-46f1-adc2-e174fa9c6499", { from: [49.40955, 8.70593], to: [49.409716, 8.705883] }],
  // Studentenkarzer
  ["43f7b31c-f1e5-444b-b887-098b262dc56c", { from: [49.41035, 8.70622], to: [49.411342, 8.7067031] }],
  // Kurpfälzisches Museum
  ["ddb0c7bc-c552-4d5b-a419-33778a08b91f", { from: [49.41095, 8.69974], to: [49.411342, 8.7029391] }],
  // Café Knösel
  ["ee2c7f0a-5ae4-4aa0-aa4a-36d2c4c25ded", { from: [49.41231, 8.70901], to: [49.4123691, 8.7089931] }],
  // Schnitzelbank
  ["665a1ddc-fdf4-4e99-8be8-d1a8303d52fd", { from: [49.41093, 8.70483], to: [49.4114367, 8.7023252] }],
  // Neckarwiese – Park an der Uferstraße
  ["ec0ec803-b698-45e2-9633-5d3d61fac8b8", { from: [49.41487, 8.6932], to: [49.4125113, 8.6874517] }]
]);

function correctHeidelbergPositions(pois) {
  let changed = false;
  for (const poi of pois) {
    const fix = positions.get(poi.id);
    if (!fix || poi.lat !== fix.from[0] || poi.lng !== fix.from[1]) continue;
    [poi.lat, poi.lng] = fix.to;
    changed = true;
  }
  return changed;
}

module.exports = { correctHeidelbergPositions };
