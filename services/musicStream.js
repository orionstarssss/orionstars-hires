const customTracks = require("../customTracks.json");

const MONOCHROME_INSTANCES = [
  "https://tracks.monochrome.tf",
  "https://triton.squid.wtf",
  "https://hifi-one.spotisaver.net"
];

const BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Origin": "https://monochrome.tf",
  "Referer": "https://monochrome.tf/"
};

function findCustomTrack(id, trackTitle, artistName) {
  if (customTracks[id]) return customTracks[id];
  const cleanTitle = (trackTitle || "").toLowerCase().trim();
  const cleanArtist = (artistName || "").toLowerCase().trim();

  if (cleanTitle && cleanArtist && customTracks[`${cleanTitle} - ${cleanArtist}`]) {
    return customTracks[`${cleanTitle} - ${cleanArtist}`];
  }
  if (cleanTitle && customTracks[cleanTitle]) {
    return customTracks[cleanTitle];
  }
  return null;
}

async function fetchMonochromeLossless(query, debugLog) {
  for (const host of MONOCHROME_INSTANCES) {
    try {
      const sRes = await fetch(
        `${host}/search/?s=${encodeURIComponent(query)}`,
        { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(4000) }
      );
      if (!sRes.ok) {
        debugLog.push(`${host} search HTTP ${sRes.status}`);
        continue;
      }

      const sJson = await sRes.json();
      const items = sJson?.data?.items || sJson?.items || sJson?.tracks || [];
      const top = items[0];
      if (!top?.id) {
        debugLog.push(`${host} no track id`);
        continue;
      }

      const tRes = await fetch(
        `${host}/track/?id=${top.id}&quality=LOSSLESS`,
        { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(4500) }
      );
      if (!tRes.ok) {
        debugLog.push(`${host} track HTTP ${tRes.status}`);
        continue;
      }

      const tJson = await tRes.json();
      const directUrl =
        tJson?.data?.OriginalTrackUrl ||
        tJson?.OriginalTrackUrl ||
        tJson?.data?.url ||
        tJson?.url;

      if (directUrl && directUrl.startsWith("http")) {
        return {
          url: directUrl,
          format: "flac",
          mimeType: "audio/flac",
          audioQuality: "Hi-Res Lossless",
          name: "FLAC Lossless",
          title: `${top.title || query}`
        };
      }
      debugLog.push(`${host} no direct URL`);
    } catch (e) {
      debugLog.push(`${host} err: ${e.cause?.code || e.message}`);
    }
  }
  return null;
}

// Pencari full-track lengkap (semua lagu Indonesia & Barat) via InnerTube Android Client
async function fetchInnerTubeAudio(query, debugLog) {
  try {
    const searchRes = await fetch(
      "https://www.youtube.com/youtubei/v1/search?prettyPrint=false",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          context: {
            client: {
              clientName: "WEB",
              clientVersion: "2.20241126.01.00"
            }
          },
          query: `${query} official audio`
        }),
        signal: AbortSignal.timeout(4000)
      }
    );

    const searchData = await searchRes.json();
    const rawText = JSON.stringify(searchData);
    const match = rawText.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    const videoId = match?.[1];

    if (!videoId) {
      debugLog.push("InnerTube: videoId not found");
      return null;
    }

    // Ambil direct audio stream pakai client ANDROID_VR / IOS (tidak dikunci IP seperti WEB)
    const playerRes = await fetch(
      "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)"
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: "IOS",
              clientVersion: "19.29.1",
              deviceModel: "iPhone16,2",
              osVersion: "17.5.1.21F90"
            }
          },
          videoId
        }),
        signal: AbortSignal.timeout(4500)
      }
    );

    const playerData = await playerRes.json();
    const formats = playerData?.streamingData?.adaptiveFormats || [];
    const audioOnly = formats
      .filter((f) => f.mimeType && f.mimeType.startsWith("audio/mp4") && f.url)
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

    if (audioOnly[0]?.url) {
      return {
        url: audioOnly[0].url,
        format: "m4a",
        mimeType: "audio/mp4",
        audioQuality: "High Quality AAC",
        name: "OrionStars Full Audio",
        title: query
      };
    }

    debugLog.push(`InnerTube player status: ${playerData?.playabilityStatus?.status || "no url"}`);
  } catch (e) {
    debugLog.push(`InnerTube err: ${e.message}`);
  }
  return null;
}

async function getStream(type, id, debug = false) {
  const streams = [];
  const debugLog = [];
  let trackTitle = "";
  let artistName = "";
  let searchQuery = id.replace(/^(dz_|dz:|track_|pm_|os_|qb_)/, "");

  if (id.startsWith("dz_") || id.startsWith("dz:")) {
    const trackId = id.replace(/^dz[_:]/, "");
    try {
      const dzRes = await fetch(`https://api.deezer.com/track/${trackId}`);
      const dzData = await dzRes.json();
      if (dzData && dzData.title) {
        trackTitle = dzData.title;
        artistName = dzData.artist?.name || "";
        searchQuery = `${trackTitle} ${artistName}`.trim();
        debugLog.push(`Deezer meta OK: ${searchQuery}`);
      }
    } catch (e) {
      debugLog.push(`Deezer err: ${e.message}`);
    }
  } else {
    trackTitle = searchQuery;
  }

  // 1. Custom FLAC pribadi dari customTracks.json
  const custom = findCustomTrack(id, trackTitle, artistName);
  if (custom) {
    streams.push({
      name: custom.quality || "FLAC 24-bit • 192kHz",
      title: custom.title || trackTitle || id,
      format: "flac",
      mimeType: "audio/flac",
      audioQuality: "Hi-Res Lossless",
      url: custom.url
    });
  }

  // 2. Monochrome / Tidal Lossless API (dengan browser headers)
  if (streams.length === 0) {
    const lossless = await fetchMonochromeLossless(searchQuery, debugLog);
    if (lossless) streams.push(lossless);
  }

  // 3. InnerTube iOS Full-Track AAC (semua lagu lokal & internasional, tanpa IP-lock)
  if (streams.length === 0) {
    const fullTrack = await fetchInnerTubeAudio(searchQuery, debugLog);
    if (fullTrack) streams.push(fullTrack);
  }

  if (debug) {
    return { streams, debugLog, searchQuery };
  }
  return streams;
}

module.exports = { getStream };
