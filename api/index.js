const express = require("express");
const cors = require("cors");
const manifest = require("../manifest");
const { getCatalog } = require("../services/musicCatalog");
const { getStream } = require("../services/musicStream");

const app = express();
app.use(cors());

app.use((req, res, next) => {
  console.log(`[BITCHORD REQ] ${req.method} ${req.originalUrl}`);
  next();
});

app.get("/", (req, res) => res.redirect("/manifest.json"));
app.get("/manifest.json", (req, res) => res.json(manifest));

// Search Handler
app.get(/^\/search/, async (req, res) => {
  try {
    const query = req.query.q || req.query.query || "";
    if (!query) return res.json({ tracks: [] });

    const tracks = await getCatalog("track", "orion_search", String(query));
    res.json({ tracks });
  } catch (err) {
    res.json({ tracks: [] });
  }
});

// Stream Handler
app.get(/^\/stream/, async (req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  try {
    const rawId = req.query.id || req.query.trackId || req.path.split("/").pop().replace(".json", "");
    const cleanId = decodeURIComponent(String(rawId)).replace(/^dz:/i, "dz_");
    const isDebug = req.query.debug === "1";

    const result = await getStream("track", cleanId, isDebug);
    const streams = isDebug ? result.streams : result;
    const top = streams[0] || {};

    const payload = {
      url: top.url || "",
      streamUrl: top.url || "",
      format: top.format || "mp3",
      mimeType: top.mimeType || "audio/mpeg",
      audioQuality: top.audioQuality || "Hi-Res Lossless",
      streams
    };

    if (isDebug) {
      payload.debug = result.debugLog;
      payload.searchQuery = result.searchQuery;
    }

    res.json(payload);
  } catch (err) {
    res.status(200).json({ url: "", streams: [], error: err.message });
  }
});

module.exports = app;
