const customTracks = require("../customTracks.json");

// Monochrome / Tidal Lossless public API instances (menggunakan path /search/?s= dan /track/?id=)
const MONOCHROME_INSTANCES = [
  "https://tracks.monochrome.tf",
  "https://triton.squid.wtf",
  "https://hifi-one.spotisaver.net"
];

// Audius Open Music Nodes (100% CDN terbuka, durasi penuh, tanpa geo/IP lock)
const AUDIUS_NODES = [
  "https://discoveryprovider.audius.co",
  "https://dn1.monophonic.digital"
];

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
        { signal: AbortSignal.timeout(3500) }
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
        { signal: AbortSignal.timeout(4000) }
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
      debugLog.push(`${host} manifest/no direct URL`);
    } catch (e) {
      debugLog.push(`${host} err: ${e.message}`);
    }
  }
  return null;
}

async function fetchAudiusFullTrack(query, debugLog) {
  for (const node of AUDIUS_NODES) {
    try {
      const res = await fetch(
        `${node}/v1/tracks/search?query=${encodeURIComponent(query)}&limit=3&app_name=OrionStars`,
        { signal: AbortSignal.timeout(4000) }
      );
      if (!res.ok) {
        debugLog.push(`${node} HTTP ${res.status}`);
        continue;
      }

      const json = await res.json();
      const track = json?.data?.[0];
      if (!track?.id) {
        debugLog.push(`${node} empty results`);
        continue;
      }

      // Endpoint stream resmi Audius (mengembalikan HTTP 302 ke MP3 320kbps full track terbuka)
      const streamEndpoint = `${node}/v1/tracks/${track.id}/stream?app_name=OrionStars`;
      const headRes = await fetch(streamEndpoint, {
        method: "HEAD",
        redirect: "follow",
        signal: AbortSignal.timeout(3500)
      });

      const finalAudioUrl = headRes.url && headRes.url.startsWith("http") ? headRes.url : streamEndpoint;
      return {
        url: finalAudioUrl,
        format: "mp3",
        mimeType: "audio/mpeg",
        audioQuality: "High Quality 320kbps",
        name: "OrionStars Full Stream • 320kbps",
        title: `${track.title || query}`
      };
    } catch (e) {
      debugLog.push(`${node} err: ${e.message}`);
    }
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
      } else {
        debugLog.push(`Deezer meta empty for ${trackId}`);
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

  // 2. Monochrome / Tidal Lossless API
  if (streams.length === 0) {
    const lossless = await fetchMonochromeLossless(searchQuery, debugLog);
    if (lossless) streams.push(lossless);
  }

  // 3. Audius Open CDN Full-Track 320kbps
  if (streams.length === 0) {
    const audius = await fetchAudiusFullTrack(searchQuery, debugLog);
    if (audius) streams.push(audius);
  }

  if (debug) {
    return { streams, debugLog, searchQuery };
  }
  return streams;
}

module.exports = { getStream };
