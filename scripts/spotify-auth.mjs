import fs from 'node:fs';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import { stdin as input, stdout as output } from 'node:process';

const REDIRECT_URI = 'https://my-myspace-4t4.pages.dev/spotify-callback';
const SCOPES = 'user-read-currently-playing user-top-read';

function parseArgs() {
  const args = process.argv.slice(2);
  let clientId = process.env.SPOTIFY_CLIENT_ID || '';
  let clientSecret = process.env.SPOTIFY_CLIENT_SECRET || '';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--client-id') clientId = args[++i] || '';
    if (args[i] === '--client-secret') clientSecret = args[++i] || '';
  }
  return { clientId: clientId.trim(), clientSecret: clientSecret.trim() };
}

function updateDevVars(entries) {
  const path = '.dev.vars';
  const existing = fs.existsSync(path) ? fs.readFileSync(path, 'utf8').split(/\r?\n/) : [];
  const map = new Map();
  for (const line of existing) {
    const idx = line.indexOf('=');
    if (idx > 0 && !line.trim().startsWith('#')) {
      map.set(line.slice(0, idx).trim(), line.slice(idx + 1));
    }
  }
  for (const [k, v] of Object.entries(entries)) {
    map.set(k, v);
  }
  const next = [...map.entries()].map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
  fs.writeFileSync(path, next, 'utf8');
}

const rl = readline.createInterface({ input, output });
let { clientId, clientSecret } = parseArgs();
if (!clientId) clientId = (await rl.question('Spotify Client ID: ')).trim();
if (!clientSecret) clientSecret = (await rl.question('Spotify Client Secret: ')).trim();

if (!clientId || !clientSecret) {
  rl.close();
  console.error('Both SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are required.');
  process.exit(1);
}

const state = crypto.randomBytes(16).toString('hex');
const authUrl = new URL('https://accounts.spotify.com/authorize');
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('client_id', clientId);
authUrl.searchParams.set('scope', SCOPES);
authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
authUrl.searchParams.set('state', state);

console.log('\nOpen this URL in your browser to authorize Spotify:\n');
console.log(authUrl.toString() + '\n');
try {
  if (process.platform === 'win32') {
    execFileSync('rundll32.exe', ['url.dll,FileProtocolHandler', authUrl.toString()], { stdio: 'ignore' });
  }
} catch {}

const pasted = (await rl.question('Paste the authorization code (or full callback URL) here: ')).trim();
rl.close();

let code = pasted;
if (pasted.startsWith('http://') || pasted.startsWith('https://')) {
  const cbUrl = new URL(pasted);
  const returnedState = cbUrl.searchParams.get('state');
  if (returnedState && returnedState !== state) {
    console.error('State mismatch; aborting.');
    process.exit(1);
  }
  code = cbUrl.searchParams.get('code') || '';
}

if (!code) {
  console.error('No authorization code provided.');
  process.exit(1);
}

const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
  method: 'POST',
  headers: {
    'authorization': `Basic ${basic}`,
    'content-type': 'application/x-www-form-urlencoded',
  },
  body: new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
  }),
});

const tokenData = await tokenRes.json();
if (!tokenRes.ok || !tokenData.refresh_token) {
  console.error('Token exchange failed:', tokenData);
  process.exit(1);
}

const secrets = {
  SPOTIFY_CLIENT_ID: clientId,
  SPOTIFY_CLIENT_SECRET: clientSecret,
  SPOTIFY_REFRESH_TOKEN: tokenData.refresh_token,
};

updateDevVars(secrets);
console.log('Updated .dev.vars with Spotify credentials.');

const tmpSecretsFile = '.spotify-secrets.tmp.json';
fs.writeFileSync(tmpSecretsFile, JSON.stringify(secrets), 'utf8');
try {
  const res = spawnSync(
    'npx.cmd',
    ['wrangler', 'pages', 'secret', 'bulk', tmpSecretsFile, '--project-name=my-myspace'],
    { stdio: 'inherit', shell: true },
  );
  if (res.status !== 0) process.exit(res.status || 1);
} finally {
  if (fs.existsSync(tmpSecretsFile)) fs.unlinkSync(tmpSecretsFile);
}

console.log('Uploaded Spotify secrets to Cloudflare Pages (my-myspace). Redeploying...');
const dep = spawnSync('npx.cmd', ['wrangler', 'pages', 'deploy', 'public', '--project-name=my-myspace'], {
  stdio: 'inherit',
  shell: true,
});
process.exit(dep.status || 0);
