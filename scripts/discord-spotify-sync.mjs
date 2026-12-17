import fs from 'node:fs';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const ENV_FILE = '.discord-sync.env';
const DEFAULT_SITE_URL = 'https://my-myspace-4t4.pages.dev';
const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';

function loadEnvFile(path) {
  if (!fs.existsSync(path)) return {};
  const out = {};
  for (const line of fs.readFileSync(path, 'utf8').split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx > 0 && !line.trim().startsWith('#')) {
      out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  return out;
}

function saveEnvFile(path, entries) {
  const lines = Object.entries(entries)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${v}`);
  fs.writeFileSync(path, lines.join('\n') + '\n', 'utf8');
}

const saved = loadEnvFile(ENV_FILE);
let botToken = process.env.DISCORD_BOT_TOKEN || saved.DISCORD_BOT_TOKEN || '';
let userId = process.env.DISCORD_USER_ID || saved.DISCORD_USER_ID || '';
let adminKey = process.env.ADMIN_KEY || saved.ADMIN_KEY || '';
const siteUrl = (process.env.MYPERSONALSPACE_URL || saved.MYPERSONALSPACE_URL || DEFAULT_SITE_URL).replace(/\/$/, '');

if (!botToken || !userId || !adminKey) {
  const rl = readline.createInterface({ input, output });
  if (!botToken) botToken = (await rl.question('Discord Bot Token: ')).trim();
  if (!userId) userId = (await rl.question('Your Discord User ID (17-22 digits): ')).trim();
  if (!adminKey) adminKey = (await rl.question('MyPersonalSpace Production ADMIN_KEY: ')).trim();
  rl.close();
  saveEnvFile(ENV_FILE, {
    DISCORD_BOT_TOKEN: botToken,
    DISCORD_USER_ID: userId,
    ADMIN_KEY: adminKey,
    MYPERSONALSPACE_URL: siteUrl,
  });
  console.log(`Saved settings to ${ENV_FILE} (gitignored).`);
}

if (!botToken || !/^\d{17,22}$/.test(userId) || !adminKey) {
  console.error('Missing DISCORD_BOT_TOKEN, valid numeric DISCORD_USER_ID, or ADMIN_KEY.');
  process.exit(1);
}

let lastKey = null;

async function fetchProfileSettings() {
  const res = await fetch(`${siteUrl}/api/profile`);
  if (!res.ok) return {};
  const data = await res.json().catch(() => ({}));
  return data.settings || {};
}

async function pushSongSettings(settings) {
  const res = await fetch(`${siteUrl}/api/admin`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-admin-key': adminKey,
    },
    body: JSON.stringify({ action: 'update_settings', settings }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`/api/admin HTTP ${res.status}: ${body}`);
  }
}

async function handleActivities(activities = []) {
  const sp = activities.find((a) => a && a.type === 2 && a.name === 'Spotify' && a.sync_id);

  if (sp) {
    const title = [sp.details, sp.state].filter(Boolean).join(' — ') || 'Spotify Track';
    const url = `https://open.spotify.com/track/${sp.sync_id}`;
    const stateKey = `now:${sp.sync_id}`;
    if (stateKey === lastKey) return;

    await pushSongSettings({
      song_title: title,
      song_url: url,
      song_source: 'now_playing',
    });
    lastKey = stateKey;
    console.log(`[Now Playing] ${title} (${url})`);
    return;
  }

  if (lastKey === 'paused') return;

  const current = await fetchProfileSettings();
  const favTitle = current.fav_song_title || '';
  const favUrl = current.fav_song_url || '';
  await pushSongSettings({
    song_title: favTitle,
    song_url: favUrl,
    song_source: favUrl ? 'top_fav' : 'manual',
  });
  lastKey = 'paused';
  console.log(favUrl ? `[Paused -> Favorite] ${favTitle || favUrl}` : '[Paused -> Cleared now playing]');
}

let seq = null;
let heartbeatTimer = null;
let reconnectDelay = 2000;

function connect() {
  const ws = new WebSocket(GATEWAY_URL);

  ws.addEventListener('open', () => {
    console.log('Connected to Discord Gateway...');
    reconnectDelay = 2000;
  });

  ws.addEventListener('message', async (event) => {
    let payload;
    try {
      payload = JSON.parse(String(event.data));
    } catch {
      return;
    }

    if (payload.s !== null && payload.s !== undefined) seq = payload.s;

    // HELLO
    if (payload.op === 10) {
      const interval = payload.d.heartbeat_interval;
      clearInterval(heartbeatTimer);
      heartbeatTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ op: 1, d: seq }));
        }
      }, interval);

      ws.send(JSON.stringify({
        op: 2,
        d: {
          token: botToken,
          intents: 257, // GUILDS (1) + GUILD_PRESENCES (256)
          properties: {
            os: process.platform,
            browser: 'MyPersonalSpace',
            device: 'MyPersonalSpace',
          },
        },
      }));
      return;
    }

    // RECONNECT / INVALID SESSION
    if (payload.op === 7 || payload.op === 9) {
      ws.close();
      return;
    }

    if (payload.op !== 0) return;

    if (payload.t === 'READY') {
      console.log(`Logged in as ${payload.d?.user?.username || 'bot'}. Watching user ${userId}...`);
    } else if (payload.t === 'GUILD_CREATE') {
      const pres = (payload.d?.presences || []).find((p) => p.user?.id === userId);
      if (pres) {
        await handleActivities(pres.activities || []).catch((err) => console.error(err.message));
      }
    } else if (payload.t === 'PRESENCE_UPDATE' && payload.d?.user?.id === userId) {
      await handleActivities(payload.d.activities || []).catch((err) => console.error(err.message));
    }
  });

  ws.addEventListener('close', (ev) => {
    clearInterval(heartbeatTimer);
    console.warn(`Discord Gateway closed (${ev.code} ${ev.reason || ''}). Reconnecting in ${reconnectDelay / 1000}s...`);
    setTimeout(connect, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 60000);
  });

  ws.addEventListener('error', (err) => {
    console.error('WebSocket error:', err.message || err);
  });
}

connect();
