export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }
  });
}

export async function isAdmin(request, env) {
  const provided = request.headers.get('x-admin-key') || '';
  const expected = env.ADMIN_KEY || '';
  if (!provided || !expected) return false;

  // Constant-time comparison via SHA-256 digests (always 32 bytes)
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(provided)),
    crypto.subtle.digest('SHA-256', enc.encode(expected))
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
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
