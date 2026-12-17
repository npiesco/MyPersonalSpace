import { json, isAdmin } from '../../lib/api-helpers.js';

export const ALLOWED_REACTIONS = ['👍', '👎', '❤️', '😂', '😮', '😢', '😡', '🔥'];
const ALLOWED_REACTION_SET = new Set(ALLOWED_REACTIONS);

export async function onRequestPost({ request, env }) {
  const setting = await env.DB
    .prepare("SELECT value FROM settings WHERE key = 'comments_enabled'")
    .first();

  if (setting?.value !== 'true') {
    return json({ error: 'Comments are currently turned off.' }, 403);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }

  if (payload.action === 'react') {
    const commentId = Number(payload.comment_id);
    const emoji = String(payload.emoji || '').trim();
    const reactorId = String(payload.reactor_id || '').trim();

    if (!Number.isInteger(commentId) || commentId <= 0) {
      return json({ error: 'Invalid comment id.' }, 400);
    }
    if (!ALLOWED_REACTION_SET.has(emoji)) {
      return json({ error: 'Unsupported reaction emoji.' }, 400);
    }
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(reactorId)) {
      return json({ error: 'Invalid reactor id.' }, 400);
    }

    const exists = await env.DB
      .prepare('SELECT id FROM comments WHERE id = ?')
      .bind(commentId)
      .first();
    if (!exists) {
      return json({ error: 'Comment not found.' }, 404);
    }

    const existing = await env.DB
      .prepare('SELECT 1 AS hit FROM comment_reactions WHERE comment_id = ? AND reactor_id = ? AND emoji = ?')
      .bind(commentId, reactorId, emoji)
      .first();

    let active = false;
    if (existing) {
      await env.DB
        .prepare('DELETE FROM comment_reactions WHERE comment_id = ? AND reactor_id = ? AND emoji = ?')
        .bind(commentId, reactorId, emoji)
        .run();
    } else {
      await env.DB
        .prepare('INSERT INTO comment_reactions (comment_id, reactor_id, emoji) VALUES (?, ?, ?)')
        .bind(commentId, reactorId, emoji)
        .run();
      active = true;
    }

    const countsRes = await env.DB
      .prepare(`
        SELECT emoji, COUNT(*) AS count,
               MAX(CASE WHEN reactor_id = ? THEN 1 ELSE 0 END) AS mine
        FROM comment_reactions
        WHERE comment_id = ?
        GROUP BY emoji
        ORDER BY count DESC, emoji ASC
      `)
      .bind(reactorId, commentId)
      .all();

    return json({
      comment_id: commentId,
      emoji,
      active,
      reactions: (countsRes.results || []).map((r) => ({
        emoji: r.emoji,
        count: Number(r.count) || 0,
        mine: Boolean(r.mine),
      })),
    });
  }

  const author = String(payload.author || '').trim().slice(0, 40);
  const body = String(payload.body || '').trim().slice(0, 500);

  if (!author || !body) {
    return json({ error: 'Name and comment are required.' }, 400);
  }

  let resolvedParentId = null;
  if (payload.parent_id !== undefined && payload.parent_id !== null && payload.parent_id !== '') {
    const requestedParentId = Number(payload.parent_id);
    if (!Number.isInteger(requestedParentId) || requestedParentId <= 0) {
      return json({ error: 'Invalid parent comment id.' }, 400);
    }
    const target = await env.DB
      .prepare('SELECT id, parent_id FROM comments WHERE id = ?')
      .bind(requestedParentId)
      .first();
    if (!target) {
      return json({ error: 'Parent comment not found.' }, 404);
    }
    // Enforce strictly 1-level threading: replying to any reply attaches directly to the root comment.
    resolvedParentId = target.parent_id ?? target.id;
  }

  const result = await env.DB
    .prepare('INSERT INTO comments (parent_id, author, body) VALUES (?, ?, ?) RETURNING id, parent_id, author, body, created_at')
    .bind(resolvedParentId, author, body)
    .first();

  return json({ comment: { ...result, reactions: [] } }, 201);
}

export async function onRequestPut({ request, env }) {
  if (!(await isAdmin(request, env))) {
    return json({ error: 'Unauthorized.' }, 401);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }

  const id = Number(payload.id);
  const author = String(payload.author || '').trim().slice(0, 40);
  const body = String(payload.body || '').trim().slice(0, 500);

  if (!Number.isInteger(id) || id <= 0) {
    return json({ error: 'Invalid comment id.' }, 400);
  }
  if (!author || !body) {
    return json({ error: 'Name and comment are required.' }, 400);
  }

  const updated = await env.DB
    .prepare('UPDATE comments SET author = ?, body = ? WHERE id = ? RETURNING id, parent_id, author, body, created_at')
    .bind(author, body, id)
    .first();

  if (!updated) {
    return json({ error: 'Comment not found.' }, 404);
  }

  return json({ comment: updated });
}

export async function onRequestDelete({ request, env }) {
  if (!(await isAdmin(request, env))) {
    return json({ error: 'Unauthorized.' }, 401);
  }

  const url = new URL(request.url);
  const id = Number(url.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return json({ error: 'Invalid comment id.' }, 400);
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM comment_reactions WHERE comment_id = ? OR comment_id IN (SELECT id FROM comments WHERE parent_id = ?)').bind(id, id),
    env.DB.prepare('DELETE FROM comments WHERE parent_id = ?').bind(id),
    env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(id),
  ]);
  return json({ deleted: id });
}
