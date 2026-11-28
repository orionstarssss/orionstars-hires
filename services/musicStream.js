const customTracks = require("../customTracks.json");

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

// 1. NetEase Cloud Music API (Katalog lengkap internasional & Asia, 320kbps MP3/FLAC terbuka)
async function fetchNeteaseFullTrack(query, debugLog) {
  try {
    const searchUrl = `https://music.163.com/api/search/get/web?s=${encodeURIComponent(query)}&type=1&offset=0&total=true&limit=5`;
    const sRes = await fetch(searchUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Referer": "https://music.163.com/"
      },
      signal: AbortSignal.timeout(4000)
    });

    if (!sRes.ok) {
      debugLog.push(`NetEase search HTTP ${sRes.status}`);
      return null;
    }

    const sData = await sRes.json();
    const songs = sData?.result?.songs || [];
    const topSong = songs[0];

    if (!topSong?.id) {
      debugLog.push("NetEase: no song found");
      return null;
    }

    // Cek ketersediaan direct stream URL (320kbps MP3)
    const playerUrl = `https://music.163.com/api/song/enhance/player/url?ids=[${topSong.id}]&br=320000`;
    const pRes = await fetch(playerUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Referer": "https://music.163.com/"
      },
      signal: AbortSignal.timeout(4000)
    });

    const pData = await pRes.json();
    const audioUrl = pData?.data?.[0]?.url;

    if (audioUrl && audioUrl.startsWith("http")) {
      // Pastikan memakai HTTPS
      const secureUrl = audioUrl.replace(/^http:\/\//i, "https://");
      return {
        url: secureUrl,
        format: "mp3",
        mimeType: "audio/mpeg",
        audioQuality: "High Quality 320kbps",
        name: "OrionStars 320kbps",
        title: `${topSong.name || query}`
      };
    }

    debugLog.push(`NetEase: track ${topSong.id} VIP/no direct url`);
  } catch (e) {
    debugLog.push(`NetEase err: ${e.message}`);
  }
  return null;
}

// 2. SoundCloud Public API v2 (Full-length tracks, CDN terbuka tanpa IP-lock)
async function fetchSoundCloudFullTrack(query, debugLog) {
  try {
    // Ambil client_id dinamis dari halaman publik SoundCloud
    const scHome = await fetch("https://soundcloud.com", {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(4000)
    });
    const html = await scHome.text();
    const scriptMatches = [...html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)];
    let clientId = "";

    for (const m of scriptMatches.slice(-3)) {
      const jsRes = await fetch(m[1], { signal: AbortSignal.timeout(3000) });
      const jsText = await jsRes.text();
      const idMatch = jsText.match(/client_id:"([a-zA-Z0-9]{32})"/);
      if (idMatch) {
        clientId = idMatch[1];
        break;
      }
    }

    if (!clientId) {
      debugLog.push("SoundCloud: client_id not found");
      return null;
    }

    const searchRes = await fetch(
      `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${clientId}&limit=5`,
      { signal: AbortSignal.timeout(4000) }
    );
    const searchData = await searchRes.json();
    const track = (searchData?.collection || []).find(
      (t) => t.media?.transcodings?.some((tr) => tr.format?.protocol === "progressive")
    );

    if (!track) {
      debugLog.push("SoundCloud: no progressive stream track");
      return null;
    }

    const progressive = track.media.transcodings.find(
      (tr) => tr.format?.protocol === "progressive"
    );

    const streamInfoRes = await fetch(
      `${progressive.url}?client_id=${clientId}`,
      { signal: AbortSignal.timeout(4000) }
    );
    const streamInfo = await streamInfoRes.json();

    if (streamInfo?.url) {
      return {
        url: streamInfo.url,
        format: "mp3",
        mimeType: "audio/mpeg",
        audioQuality: "High Quality Audio",
        name: "OrionStars Stream",
        title: `${track.title || query}`
      };
    }
  } catch (e) {
    debugLog.push(`SoundCloud err: ${e.message}`);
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

  // 2. NetEase Cloud Music 320kbps Full Track
  if (streams.length === 0) {
    const netease = await fetchNeteaseFullTrack(searchQuery, debugLog);
    if (netease) streams.push(netease);
  }

  // 3. SoundCloud Progressive Full Track CDN
  if (streams.length === 0) {
    const sc = await fetchSoundCloudFullTrack(searchQuery, debugLog);
    if (sc) streams.push(sc);
  }

  if (debug) {
    return { streams, debugLog, searchQuery };
  }
  return streams;
}

module.exports = { getStream };
