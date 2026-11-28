const express = require("express");
const cors = require("cors");
const { Readable } = require("stream");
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

// Streaming Proxy tanpa limit memori (Pipe langsung)
app.get("/proxy-audio", async (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl) return res.status(400).end();

  try {
    const headers = {
      "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36"
    };
    if (req.headers.range) {
      headers["Range"] = req.headers.range;
    }

    const upstream = await fetch(targetUrl, { headers });
    res.status(upstream.status);

    ["content-type", "content-length", "content-range", "accept-ranges"].forEach((h) => {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    });

    if (upstream.body) {
      Readable.fromWeb(upstream.body).pipe(res);
    } else {
      res.end();
    }
  } catch (err) {
    console.error("[PROXY ERR]", err.message);
    res.status(502).end();
  }
});

// Stream Handler
app.get(/^\/stream/, async (req, res) => {
  try {
    const rawId = req.query.id || req.query.trackId || req.path.split("/").pop().replace(".json", "");
    const cleanId = decodeURIComponent(String(rawId)).replace(/^dz:/i, "dz_");
    const streams = await getStream("track", cleanId);
    const top = streams[0] || {};

    if (!top.url) {
      return res.json({ url: "", streams: [] });
    }

    // Gunakan direct CDN URL jika sudah HTTPS publik (saavncdn / R2 / monochrome), agar ExoPlayer native bisa streaming & seek tanpa batas Vercel
    const finalUrl = top.url;

    res.json({
      url: finalUrl,
      streamUrl: finalUrl,
      format: top.format || "m4a",
      mimeType: top.mimeType || "audio/mp4",
      audioQuality: top.audioQuality || "High Quality 320kbps",
      bitrate: top.format === "flac" ? 1411 : 320,
      streams: streams.map((s) => ({
        ...s,
        url: s.url,
        format: s.format || "m4a",
        mimeType: s.mimeType || "audio/mp4"
      }))
    });
  } catch (err) {
    res.json({ url: "", streams: [] });
  }
});

module.exports = app;
