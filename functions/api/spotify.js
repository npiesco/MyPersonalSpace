import { json } from '../../lib/api-helpers.js';

function mapTrack(item) {
  if (!item || !item.id) return null;
  const artists = (item.artists || []).map((a) => a.name).filter(Boolean).join(', ');
  const artUrl = item.album?.images?.[0]?.url || '';
  return {
    id: item.id,
    title: item.name || 'Unknown Track',
    artist: artists || 'Unknown Artist',
    album: item.album?.name || '',
    art_url: artUrl,
    spotify_url: item.external_urls?.spotify || `https://open.spotify.com/track/${item.id}`,
    preview_url: item.preview_url || '',
  };
}

async function getAccessToken(env) {
  const basic = btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`);
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'authorization': `Basic ${basic}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: env.SPOTIFY_REFRESH_TOKEN,
    }),
  });
  if (!res.ok) {
    throw new Error(`Spotify token error (${res.status})`);
  }
  const data = await res.json();
  if (!data.access_token) throw new Error('Spotify token missing access_token');
  return data.access_token;
}

async function getTopFavTrack(token) {
  for (const range of ['short_term', 'medium_term', 'long_term']) {
    const res = await fetch(
      `https://api.spotify.com/v1/me/top/tracks?limit=1&time_range=${range}`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    if (!res.ok) continue;
    const data = await res.json();
    const track = mapTrack(data.items?.[0]);
    if (track) return track;
  }
  return null;
}

export async function onRequestGet({ request, env }) {
  if (!env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_CLIENT_SECRET || !env.SPOTIFY_REFRESH_TOKEN) {
    return json({ configured: false, source: 'fallback', track: null });
  }

  const cacheKey = new Request(new URL(request.url).toString(), { method: 'GET' });
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  try {
    const token = await getAccessToken(env);
    const nowRes = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
      headers: { authorization: `Bearer ${token}` },
    });

    let payload = null;
    if (nowRes.status === 200) {
      const nowData = await nowRes.json().catch(() => null);
      if (nowData?.is_playing && nowData?.item?.type === 'track') {
        const track = mapTrack(nowData.item);
        if (track) payload = { configured: true, source: 'now_playing', track };
      }
    }

    if (!payload) {
      const favTrack = await getTopFavTrack(token);
      payload = {
        configured: true,
        source: favTrack ? 'top_fav' : 'fallback',
        track: favTrack,
      };
    }

    const response = new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=15, s-maxage=15',
      },
    });
    if (cache) await cache.put(cacheKey, response.clone());
    return response;
  } catch (err) {
    return json({ configured: true, source: 'fallback', track: null, error: err.message }, 502);
  }
}
