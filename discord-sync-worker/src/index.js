import { DurableObject } from 'cloudflare:workers';

// Retained as a no-op class so the existing DO namespace remains valid without accruing runtime duration.
export class DiscordGatewayDO extends DurableObject {}

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'cache-control': 'no-store',
};

function jsonCors(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

async function readSongSettings(env) {
  const rows = await env.DB
    .prepare(
      "SELECT key, value FROM settings WHERE key IN ('song_title','song_url','song_source','fav_song_title','fav_song_url','last_discord_sync_at','last_discord_error')",
    )
    .all();
  return Object.fromEntries((rows.results || []).map((r) => [r.key, r.value]));
}

async function writeSettings(env, entries) {
  const stmts = Object.entries(entries).map(([k, v]) =>
    env.DB.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).bind(k, String(v ?? '')),
  );
  if (stmts.length) await env.DB.batch(stmts);
}

async function applyTrackState(env, { playing, title, url, dedupKey }) {
  const prevRow = await env.DB
    .prepare("SELECT value FROM settings WHERE key = 'last_sync_key'")
    .first();
  const prevKey = prevRow?.value || '';

  if (playing && url) {
    if (dedupKey !== prevKey) {
      await env.DB.prepare(`
        INSERT INTO song_history (track_url, title, plays, last_played_at)
        VALUES (?, ?, 1, datetime('now'))
        ON CONFLICT(track_url) DO UPDATE SET
          title = excluded.title,
          plays = song_history.plays + 1,
          last_played_at = datetime('now')
      `).bind(url, title).run();

      const topFav = await env.DB
        .prepare("SELECT track_url, title FROM song_history WHERE track_url LIKE 'https://open.spotify.com/track/%' ORDER BY plays DESC, last_played_at DESC LIMIT 1")
        .first();

      await writeSettings(env, {
        song_title: title,
        song_url: url,
        song_source: 'now_playing',
        last_sync_key: dedupKey,
        last_discord_sync_at: new Date().toISOString(),
        last_discord_error: '',
        ...(topFav ? { fav_song_title: topFav.title, fav_song_url: topFav.track_url } : {}),
      });
      return true;
    }

    await writeSettings(env, {
      last_discord_sync_at: new Date().toISOString(),
      last_discord_error: '',
    });
    return false;
  }

  if (prevKey !== 'paused') {
    const topFav = await env.DB
      .prepare("SELECT track_url, title FROM song_history WHERE track_url LIKE 'https://open.spotify.com/track/%' ORDER BY plays DESC, last_played_at DESC LIMIT 1")
      .first();
    const current = await readSongSettings(env);
    const favTitle = topFav?.title || current.fav_song_title || '';
    const favUrl = topFav?.track_url || current.fav_song_url || '';

    await writeSettings(env, {
      ...(favUrl ? { song_title: favTitle, song_url: favUrl, song_source: 'top_fav' } : {}),
      last_sync_key: 'paused',
      last_discord_sync_at: new Date().toISOString(),
      last_discord_error: '',
    });
    return Boolean(favUrl);
  }

  await writeSettings(env, {
    last_discord_sync_at: new Date().toISOString(),
    last_discord_error: '',
  });
  return false;
}

async function fetchDiscordPresenceSnapshot(env) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_USER_ID) {
    throw new Error('Missing DISCORD_BOT_TOKEN or DISCORD_USER_ID secret');
  }

  const resp = await fetch('https://gateway.discord.gg/?v=10&encoding=json', {
    headers: { Upgrade: 'websocket' },
  });
  const ws = resp.webSocket;
  if (!ws) {
    throw new Error(`Discord Gateway upgrade failed (${resp.status})`);
  }
  ws.accept();

  return await new Promise((resolve, reject) => {
    let settled = false;
    let remainingGuilds = null;
    const seenGuilds = new Set();

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      try {
        ws.close(1000, 'Snapshot complete');
      } catch {}
      if (err) reject(err);
      else resolve(value);
    };

    const signal = AbortSignal.timeout(8000);
    signal.addEventListener('abort', () => finish(new Error('Discord Gateway snapshot timed out')), { once: true });

    ws.addEventListener('error', () => finish(new Error('Discord Gateway WebSocket error')));
    ws.addEventListener('close', (ev) => {
      if (!settled) finish(new Error(`Discord Gateway closed early (${ev.code})`));
    });

    ws.addEventListener('message', (event) => {
      let payload;
      try {
        payload = JSON.parse(String(event.data));
      } catch {
        return;
      }

      if (payload.op === 10) {
        ws.send(JSON.stringify({
          op: 2,
          d: {
            token: env.DISCORD_BOT_TOKEN,
            intents: 257, // GUILDS (1) + GUILD_PRESENCES (256)
            properties: {
              os: 'cloudflare-workers',
              browser: 'MyPersonalSpace',
              device: 'MyPersonalSpace',
            },
          },
        }));
        return;
      }

      if (payload.op !== 0) return;

      if (payload.t === 'READY') {
        remainingGuilds = (payload.d?.guilds || []).length;
        if (remainingGuilds === 0) finish(null, { status: 'no_guilds', activities: [] });
        return;
      }

      if (payload.t === 'GUILD_CREATE') {
        if (payload.d?.id) seenGuilds.add(payload.d.id);
        const pres = (payload.d?.presences || []).find((p) => p.user?.id === env.DISCORD_USER_ID);
        if (pres) {
          finish(null, {
            status: pres.status || 'online',
            client_status: pres.client_status || {},
            activities: pres.activities || [],
          });
          return;
        }
        if (remainingGuilds !== null && seenGuilds.size >= remainingGuilds) {
          finish(null, { status: 'offline', client_status: {}, activities: [] });
        }
      }
    });
  });
}

async function syncLastFm(env) {
  if (!env.LASTFM_USER || !env.LASTFM_API_KEY) return false;
  const u = new URL('https://ws.audioscrobbler.com/2.0/');
  u.searchParams.set('method', 'user.getrecenttracks');
  u.searchParams.set('user', env.LASTFM_USER);
  u.searchParams.set('api_key', env.LASTFM_API_KEY);
  u.searchParams.set('format', 'json');
  u.searchParams.set('limit', '1');
  const res = await fetch(u.toString());
  if (!res.ok) return false;

  const data = await res.json();
  const track = Array.isArray(data?.recenttracks?.track) ? data.recenttracks.track[0] : data?.recenttracks?.track;
  if (track?.['@attr']?.nowplaying !== 'true' || !track?.name) return false;

  const name = track.name;
  const artist = track?.artist?.['#text'] || '';
  const title = artist ? `${name} — ${artist}` : name;

  const cached = await env.DB
    .prepare("SELECT track_url FROM song_history WHERE title = ? AND track_url LIKE 'https://open.spotify.com/track/%' LIMIT 1")
    .bind(title)
    .first();

  let url = cached?.track_url || '';
  if (!url) {
    const itRes = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(`${name} ${artist}`)}&entity=song&limit=1`);
    if (itRes.ok) {
      const itData = await itRes.json().catch(() => null);
      url = itData?.results?.[0]?.previewUrl || '';
    }
  }
  if (!url) url = track?.url || '';
  if (!url) return false;

  await applyTrackState(env, {
    playing: true,
    title,
    url,
    dedupKey: `lfm:${title}`,
  });
  return true;
}

async function runSync(env, { minCooldownMs = 0 } = {}) {
  const current = await readSongSettings(env);
  if (minCooldownMs > 0 && current.last_discord_sync_at) {
    const age = Date.now() - Date.parse(current.last_discord_sync_at);
    if (Number.isFinite(age) && age >= 0 && age < minCooldownMs) {
      return {
        synced: false,
        cached: true,
        settings: current,
      };
    }
  }

  try {
    const usedLastFm = await syncLastFm(env);
    if (!usedLastFm) {
      const snap = await fetchDiscordPresenceSnapshot(env);
      const sp = (snap.activities || []).find((a) => a && a.type === 2 && a.name === 'Spotify' && a.sync_id);
      if (sp) {
        const title = [sp.details, sp.state].filter(Boolean).join(' — ') || 'Spotify Track';
        const url = `https://open.spotify.com/track/${sp.sync_id}`;
        await applyTrackState(env, {
          playing: true,
          title,
          url,
          dedupKey: `now:${sp.sync_id}`,
        });
      } else {
        await applyTrackState(env, { playing: false });
      }
      return {
        synced: true,
        presenceStatus: snap.status,
        clientStatus: snap.client_status,
        settings: await readSongSettings(env),
      };
    }
    return {
      synced: true,
      source: 'lastfm',
      settings: await readSongSettings(env),
    };
  } catch (err) {
    await writeSettings(env, {
      last_discord_sync_at: new Date().toISOString(),
      last_discord_error: err.message,
    });
    return {
      synced: false,
      error: err.message,
      settings: await readSongSettings(env),
    };
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === '/sync') {
      const force = url.searchParams.get('force') === '1';
      const result = await runSync(env, { minCooldownMs: force ? 0 : 25000 });
      return jsonCors(result);
    }

    const settings = await readSongSettings(env);
    return jsonCors({
      mode: 'stateless-cron-plus-sync',
      settings,
    });
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runSync(env, { minCooldownMs: 0 }));
  },
};
