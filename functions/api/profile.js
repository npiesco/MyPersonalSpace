import { json } from '../../lib/api-helpers.js';

export async function onRequestGet({ env }) {
  const [settingsRes, top8Res, commentsRes] = await env.DB.batch([
    env.DB.prepare('SELECT key, value FROM settings'),
    env.DB.prepare('SELECT slot, type, title, url, image_url, note FROM top_eight ORDER BY slot ASC LIMIT 8'),
    env.DB.prepare('SELECT id, author, body, created_at FROM comments ORDER BY id DESC LIMIT 50')
  ]);

  const settings = Object.fromEntries(
    (settingsRes.results || []).map((row) => [row.key, row.value])
  );

  return json({
    settings,
    top8: top8Res.results || [],
    comments: commentsRes.results || []
  });
}
