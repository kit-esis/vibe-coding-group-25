const express = require("express");
const path = require("node:path");

const app = express();
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.static(path.join(__dirname, "public")));

app.get("/", (req, res) => {
  res.render("index", {
    title: "StadtApp Heidelberg"
  });
});

app.listen(3000, "0.0.0.0", () => {
  console.log("Server läuft auf Port 3000");
});
