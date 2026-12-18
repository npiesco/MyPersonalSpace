import { json, getSessionUser } from '../../lib/api-helpers.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const sessionUser = await getSessionUser(request, env);
  const ridRaw = (url.searchParams.get('rid') || '').trim();
  const anonId = /^[a-zA-Z0-9_-]{8,64}$/.test(ridRaw) ? ridRaw : '';
  const reactorId = sessionUser ? `u_${sessionUser.id}` : anonId;

  const [settingsRes, top8Res, commentsRes, reactionsRes] = await env.DB.batch([
    env.DB.prepare('SELECT key, value FROM settings'),
    env.DB.prepare('SELECT slot, type, title, url, image_url, note FROM top_eight ORDER BY slot ASC LIMIT 8'),
    env.DB.prepare(`
      SELECT c.id, c.parent_id, c.user_id,
             COALESCE(u.handle, c.author) AS author,
             CASE WHEN c.user_id IS NOT NULL THEN g.name ELSE NULL END AS author_role,
             c.body, c.created_at
      FROM comments c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN user_groups g ON u.group_id = g.id
      ORDER BY c.id DESC
      LIMIT 200
    `),
    env.DB.prepare(`
      SELECT comment_id, emoji, COUNT(*) AS count,
             MAX(CASE WHEN reactor_id = ? THEN 1 ELSE 0 END) AS mine
      FROM comment_reactions
      GROUP BY comment_id, emoji
      ORDER BY count DESC, emoji ASC
    `).bind(reactorId),
  ]);

  const settings = Object.fromEntries(
    (settingsRes.results || []).map((row) => [row.key, row.value])
  );

  const reactionsByComment = {};
  for (const row of reactionsRes.results || []) {
    if (!reactionsByComment[row.comment_id]) {
      reactionsByComment[row.comment_id] = [];
    }
    reactionsByComment[row.comment_id].push({
      emoji: row.emoji,
      count: Number(row.count) || 0,
      mine: Boolean(row.mine),
    });
  }

  const comments = (commentsRes.results || []).map((c) => ({
    ...c,
    parent_id: c.parent_id ?? null,
    user_id: c.user_id ?? null,
    author_role: c.author_role ?? null,
    reactions: reactionsByComment[c.id] || [],
  }));

  return json({
    me: sessionUser,
    settings,
    top8: top8Res.results || [],
    comments,
  });
}
