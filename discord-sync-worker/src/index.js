import { DurableObject } from 'cloudflare:workers';

export class DiscordGatewayDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ws = null;
    this.seq = null;
    this.heartbeatMs = 41250;
    this.lastKey = undefined;
    this.botUser = null;
    this.lastEventAt = null;
    this.lastAckAt = null;
    this.awaitingAck = false;
    this.lastError = null;
    this.lastActivities = [];
    this.connecting = false;
  }

  async getLastKey() {
    if (this.lastKey === undefined) {
      this.lastKey = (await this.ctx.storage.get('lastKey')) ?? null;
    }
    return this.lastKey;
  }

  async setLastKey(key) {
    this.lastKey = key;
    await this.ctx.storage.put('lastKey', key);
  }

  async ensureConnected() {
    if (this.ws && this.ws.readyState === 1) return;
    if (this.connecting) return;
    if (!this.env.DISCORD_BOT_TOKEN || !this.env.DISCORD_USER_ID) {
      this.lastError = 'Missing DISCORD_BOT_TOKEN or DISCORD_USER_ID secret';
      return;
    }

    this.connecting = true;
    try {
      const resp = await fetch('https://gateway.discord.gg/?v=10&encoding=json', {
        headers: { Upgrade: 'websocket' },
      });
      const ws = resp.webSocket;
      if (!ws) {
        this.lastError = `Gateway upgrade failed (${resp.status})`;
        return;
      }

      ws.accept();
      this.ws = ws;
      this.awaitingAck = false;
      this.lastError = null;

      ws.addEventListener('message', (event) => {
        this.ctx.waitUntil(this.onMessage(String(event.data)));
      });

      ws.addEventListener('close', (ev) => {
        if (this.ws === ws) this.ws = null;
        this.lastError = `Closed (${ev.code}${ev.reason ? ': ' + ev.reason : ''})`;
        this.ctx.waitUntil(this.ctx.storage.setAlarm(Date.now() + 10000));
      });

      ws.addEventListener('error', () => {
        if (this.ws === ws) this.ws = null;
        this.lastError = 'WebSocket error';
        this.ctx.waitUntil(this.ctx.storage.setAlarm(Date.now() + 10000));
      });

      await this.ctx.storage.setAlarm(Date.now() + 30000);
    } catch (err) {
      this.lastError = err.message;
      await this.ctx.storage.setAlarm(Date.now() + 15000);
    } finally {
      this.connecting = false;
    }
  }

  async alarm() {
    if (this.ws && this.ws.readyState === 1) {
      if (this.awaitingAck) {
        try { this.ws.close(4000, 'Missed heartbeat ACK'); } catch {}
        this.ws = null;
        this.awaitingAck = false;
        this.lastError = 'Missed heartbeat ACK';
        await this.ensureConnected();
        return;
      }
      try {
        this.awaitingAck = true;
        this.ws.send(JSON.stringify({ op: 1, d: this.seq }));
      } catch {
        this.ws = null;
        this.awaitingAck = false;
      }
      await this.ctx.storage.setAlarm(Date.now() + this.heartbeatMs);
      return;
    }
    await this.ensureConnected();
  }

  async onMessage(raw) {
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return;
    }

    if (payload.s !== null && payload.s !== undefined) {
      this.seq = payload.s;
    }

    // HELLO
    if (payload.op === 10) {
      this.heartbeatMs = Math.max(15000, Math.min(Number(payload.d?.heartbeat_interval) || 41250, 45000));
      await this.ctx.storage.setAlarm(Date.now() + this.heartbeatMs);
      try {
        this.ws?.send(JSON.stringify({
          op: 2,
          d: {
            token: this.env.DISCORD_BOT_TOKEN,
            intents: 257, // GUILDS (1) + GUILD_PRESENCES (256)
            properties: {
              os: 'cloudflare-workers',
              browser: 'MyPersonalSpace',
              device: 'MyPersonalSpace',
            },
          },
        }));
      } catch (err) {
        this.lastError = err.message;
      }
      return;
    }

    // HEARTBEAT REQUEST
    if (payload.op === 1) {
      try {
        this.ws?.send(JSON.stringify({ op: 1, d: this.seq }));
      } catch {}
      return;
    }

    // HEARTBEAT ACK
    if (payload.op === 11) {
      this.awaitingAck = false;
      this.lastAckAt = new Date().toISOString();
      return;
    }

    // RECONNECT / INVALID SESSION
    if (payload.op === 7 || payload.op === 9) {
      try {
        this.ws?.close(4000, 'Reconnect requested');
      } catch {}
      this.ws = null;
      await this.ctx.storage.setAlarm(Date.now() + 5000);
      return;
    }

    if (payload.op !== 0) return;
    this.lastEventAt = new Date().toISOString();

    if (payload.t === 'READY') {
      this.botUser = payload.d?.user?.username || 'bot';
      return;
    }

    if (payload.t === 'GUILD_CREATE') {
      const pres = (payload.d?.presences || []).find((p) => p.user?.id === this.env.DISCORD_USER_ID);
      if (pres) {
        await this.syncActivities(pres.activities || []);
      }
      return;
    }

    if (payload.t === 'PRESENCE_UPDATE' && payload.d?.user?.id === this.env.DISCORD_USER_ID) {
      await this.syncActivities(payload.d.activities || []);
    }
  }

  async syncActivities(activities) {
    this.lastActivities = (activities || []).map((a) => ({
      name: a?.name,
      type: a?.type,
      details: a?.details,
      state: a?.state,
      hasSyncId: Boolean(a?.sync_id),
    }));
    const sp = activities.find((a) => a && a.type === 2 && a.name === 'Spotify' && a.sync_id);

    const prevKey = await this.getLastKey();
    if (sp) {
      const title = [sp.details, sp.state].filter(Boolean).join(' — ') || 'Spotify Track';
      const url = `https://open.spotify.com/track/${sp.sync_id}`;
      const key = `now:${sp.sync_id}`;
      if (key === prevKey) return;

      await this.env.DB.prepare(`
        INSERT INTO song_history (track_url, title, plays, last_played_at)
        VALUES (?, ?, 1, datetime('now'))
        ON CONFLICT(track_url) DO UPDATE SET
          title = excluded.title,
          plays = song_history.plays + 1,
          last_played_at = datetime('now')
      `).bind(url, title).run();

      const topFav = await this.env.DB
        .prepare('SELECT track_url, title FROM song_history ORDER BY plays DESC, last_played_at DESC LIMIT 1')
        .first();

      const next = {
        song_title: title,
        song_url: url,
        song_source: 'now_playing',
        ...(topFav ? { fav_song_title: topFav.title, fav_song_url: topFav.track_url } : {}),
      };
      await this.writeSettings(next);
      this.broadcast(next);
      await this.setLastKey(key);
      return;
    }

    if (prevKey === 'paused') return;

    const topFav = await this.env.DB
      .prepare('SELECT track_url, title FROM song_history ORDER BY plays DESC, last_played_at DESC LIMIT 1')
      .first();
    const favTitleRow = await this.env.DB.prepare("SELECT value FROM settings WHERE key = 'fav_song_title'").first();
    const favUrlRow = await this.env.DB.prepare("SELECT value FROM settings WHERE key = 'fav_song_url'").first();
    const favTitle = topFav?.title || favTitleRow?.value || '';
    const favUrl = topFav?.track_url || favUrlRow?.value || '';

    if (favUrl) {
      const next = {
        song_title: favTitle,
        song_url: favUrl,
        song_source: 'top_fav',
      };
      await this.writeSettings(next);
      this.broadcast(next);
    }
    await this.setLastKey('paused');
  }

  async syncLastFm() {
    if (!this.env.LASTFM_USER || !this.env.LASTFM_API_KEY) return;
    try {
      const u = new URL('https://ws.audioscrobbler.com/2.0/');
      u.searchParams.set('method', 'user.getrecenttracks');
      u.searchParams.set('user', this.env.LASTFM_USER);
      u.searchParams.set('api_key', this.env.LASTFM_API_KEY);
      u.searchParams.set('format', 'json');
      u.searchParams.set('limit', '1');
      const res = await fetch(u.toString());
      if (!res.ok) return;
      const data = await res.json();
      const track = Array.isArray(data?.recenttracks?.track) ? data.recenttracks.track[0] : data?.recenttracks?.track;
      const isNow = track?.['@attr']?.nowplaying === 'true';
      if (!isNow) return;

      const name = track?.name || '';
      const artist = track?.artist?.['#text'] || '';
      if (!name) return;
      const title = artist ? `${name} — ${artist}` : name;
      const key = `lfm:${title}`;
      if (key === await this.getLastKey()) return;

      let url = '';
      const cached = await this.env.DB
        .prepare("SELECT track_url FROM song_history WHERE title = ? AND track_url LIKE 'https://open.spotify.com/track/%' LIMIT 1")
        .bind(title)
        .first();
      if (cached?.track_url) {
        url = cached.track_url;
      } else {
        const itRes = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(`${name} ${artist}`)}&entity=song&limit=1`);
        if (itRes.ok) {
          const itData = await itRes.json().catch(() => null);
          url = itData?.results?.[0]?.previewUrl || '';
        }
      }
      if (!url) url = track?.url || '';
      if (!url) return;

      await this.env.DB.prepare(`
        INSERT INTO song_history (track_url, title, plays, last_played_at)
        VALUES (?, ?, 1, datetime('now'))
        ON CONFLICT(track_url) DO UPDATE SET
          title = excluded.title,
          plays = song_history.plays + 1,
          last_played_at = datetime('now')
      `).bind(url, title).run();

      const topFav = await this.env.DB
        .prepare("SELECT track_url, title FROM song_history WHERE track_url LIKE 'https://open.spotify.com/track/%' ORDER BY plays DESC, last_played_at DESC LIMIT 1")
        .first();

      const next = {
        song_title: title,
        song_url: url,
        song_source: 'now_playing',
        ...(topFav ? { fav_song_title: topFav.title, fav_song_url: topFav.track_url } : {}),
      };
      await this.writeSettings(next);
      this.broadcast(next);
      await this.setLastKey(key);
    } catch {}
  }

  async writeSettings(entries) {
    const stmts = Object.entries(entries).map(([k, v]) =>
      this.env.DB.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ).bind(k, String(v ?? '')),
    );
    await this.env.DB.batch(stmts);
  }

  broadcast(data) {
    const msg = JSON.stringify(data);
    for (const sock of this.ctx.getWebSockets()) {
      try {
        sock.send(msg);
      } catch {}
    }
  }

  async webSocketClose(ws) {
    try { ws.close(); } catch {}
  }

  async webSocketError(ws) {
    try { ws.close(); } catch {}
  }

  async fetch(request) {
    await this.ensureConnected();
    await this.syncLastFm();

    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      const rows = await this.env.DB
        .prepare("SELECT key, value FROM settings WHERE key IN ('song_title','song_url','song_source','fav_song_title','fav_song_url')")
        .all();
      const snapshot = Object.fromEntries((rows.results || []).map((r) => [r.key, r.value]));
      server.send(JSON.stringify(snapshot));
      return new Response(null, { status: 101, webSocket: client });
    }

    return Response.json({
      connected: Boolean(this.ws && this.ws.readyState === 1),
      botUser: this.botUser,
      lastKey: await this.getLastKey(),
      lastEventAt: this.lastEventAt,
      lastAckAt: this.lastAckAt,
      lastActivities: this.lastActivities,
      lastError: this.lastError,
      subscribers: this.ctx.getWebSockets().length,
    });
  }
}

export default {
  async fetch(request, env) {
    const id = env.GATEWAY.idFromName('gateway-v2');
    const stub = env.GATEWAY.get(id);
    return stub.fetch(request);
  },
  async scheduled(controller, env, ctx) {
    const id = env.GATEWAY.idFromName('gateway-v2');
    const stub = env.GATEWAY.get(id);
    ctx.waitUntil(stub.fetch('https://internal/ensure'));
  },
};
