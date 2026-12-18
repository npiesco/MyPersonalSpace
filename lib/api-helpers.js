const enc = new TextEncoder();
const dec = new TextDecoder();

export const SESSION_COOKIE = 'mps_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100000;

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function b64urlEncode(bytes) {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  const norm = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 ? '='.repeat(4 - (norm.length % 4)) : '';
  try {
    const bin = atob(norm + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export async function verifyAdminKeyValue(provided, env) {
  const expected = env.ADMIN_KEY || '';
  if (!provided || !expected) return false;
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(provided)),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key,
    256,
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(new Uint8Array(bits))}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  const salt = fromHex(parts[2]);
  const expected = fromHex(parts[3]);
  if (!Number.isInteger(iterations) || iterations < 10000 || !salt || !expected) return false;

  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    expected.length * 8,
  );
  const actual = new Uint8Array(bits);
  if (actual.length !== expected.length) return false;
  return crypto.subtle.timingSafeEqual(actual, expected);
}

function getSessionSecret(env) {
  return env.AUTH_SECRET || env.ADMIN_KEY || '';
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function createSessionCookie(request, env, userId) {
  const secret = getSessionSecret(env);
  if (!secret) throw new Error('AUTH_SECRET or ADMIN_KEY is required for sessions');

  const payloadBytes = enc.encode(JSON.stringify({ uid: userId, exp: Date.now() + SESSION_TTL_MS }));
  const body = b64urlEncode(payloadBytes);
  const key = await importHmacKey(secret);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(body)));
  const token = `${body}.${b64urlEncode(sig)}`;
  const isHttps = new URL(request.url).protocol === 'https:';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${isHttps ? '; Secure' : ''}`;
}

export function clearSessionCookie(request) {
  const isHttps = new URL(request.url).protocol === 'https:';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps ? '; Secure' : ''}`;
}

function parseCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return '';
}

export async function getSessionUser(request, env) {
  const secret = getSessionSecret(env);
  const raw = parseCookie(request, SESSION_COOKIE);
  if (!secret || !raw) return null;

  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const body = raw.slice(0, dot);
  const sigBytes = b64urlDecode(raw.slice(dot + 1));
  if (!sigBytes) return null;

  const key = await importHmacKey(secret);
  const expectedSig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(body)));
  if (sigBytes.length !== expectedSig.length || !crypto.subtle.timingSafeEqual(sigBytes, expectedSig)) {
    return null;
  }

  let claims;
  try {
    const payloadBytes = b64urlDecode(body);
    if (!payloadBytes) return null;
    claims = JSON.parse(dec.decode(payloadBytes));
  } catch {
    return null;
  }

  if (!Number.isInteger(claims?.uid) || Number(claims?.exp) <= Date.now()) {
    return null;
  }

  const user = await env.DB.prepare(`
    SELECT u.id, u.handle, u.email, u.approved, u.group_id, g.name AS group_name
    FROM users u
    JOIN user_groups g ON u.group_id = g.id
    WHERE u.id = ?
  `).bind(claims.uid).first();

  if (!user || Number(user.approved) !== 1) return null;

  return {
    id: user.id,
    handle: user.handle,
    email: user.email,
    approved: Number(user.approved) === 1,
    group_id: user.group_id,
    group_name: user.group_name,
    is_admin: user.group_name === 'Admin',
  };
}

export async function isAdmin(request, env) {
  const headerKey = request.headers.get('x-admin-key') || '';
  if (headerKey && await verifyAdminKeyValue(headerKey, env)) return true;

  const sessionUser = await getSessionUser(request, env);
  return Boolean(sessionUser?.is_admin);
}

export function isSafeHttpUrl(value, { allowRelative = false } = {}) {
  if (!value) return false;
  if (allowRelative && value.startsWith('/') && !value.startsWith('//')) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
