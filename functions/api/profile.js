import { json, getSessionUser } from '../../lib/api-helpers.js';
import { fetchWallPage, parseCursor, parsePageSize } from '../../lib/wall-queries.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const sessionUser = await getSessionUser(request, env);
  const ridRaw = (url.searchParams.get('rid') || '').trim();
  const anonId = /^[a-zA-Z0-9_-]{8,64}$/.test(ridRaw) ? ridRaw : '';
  const reactorId = sessionUser ? `u_${sessionUser.id}` : anonId;
  const limit = parsePageSize(url.searchParams.get('limit'));
  const cursor = parseCursor(url.searchParams.get('cursor'));

  const [settingsRes, top8Res, wallPage] = await Promise.all([
    env.DB.prepare('SELECT key, value FROM settings').all(),
    env.DB.prepare('SELECT slot, type, title, url, image_url, note FROM top_eight ORDER BY slot ASC LIMIT 8').all(),
    fetchWallPage(env.DB, { limit, cursor, reactorId }),
  ]);

  const settings = Object.fromEntries(
    (settingsRes.results || []).map((row) => [row.key, row.value])
  );

  return json({
    me: sessionUser,
    settings,
    top8: top8Res.results || [],
    comments: wallPage.comments,
    comments_page: wallPage.page,
  });
}
