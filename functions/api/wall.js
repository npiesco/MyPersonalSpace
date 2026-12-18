import { json, isAdmin, getSessionUser } from '../../lib/api-helpers.js';
import { fetchWallPage, parseCursor, parsePageSize } from '../../lib/wall-queries.js';

export const ALLOWED_REACTIONS = ['👍', '👎', '❤️', '😂', '😮', '😢', '😡', '🔥'];
const ALLOWED_REACTION_SET = new Set(ALLOWED_REACTIONS);

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const sessionUser = await getSessionUser(request, env);
  const ridRaw = (url.searchParams.get('rid') || '').trim();
  const anonId = /^[a-zA-Z0-9_-]{8,64}$/.test(ridRaw) ? ridRaw : '';
  const reactorId = sessionUser ? `u_${sessionUser.id}` : anonId;
  const limit = parsePageSize(url.searchParams.get('limit'));
  const cursor = parseCursor(url.searchParams.get('cursor'));

  const wallPage = await fetchWallPage(env.DB, { limit, cursor, reactorId });
  return json({
    comments: wallPage.comments,
    page: wallPage.page,
  });
}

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

  const sessionUser = await getSessionUser(request, env);

  if (payload.action === 'react') {
    const commentId = Number(payload.comment_id);
    const emoji = String(payload.emoji || '').trim();
    const rawReactorId = String(payload.reactor_id || '').trim();
    const reactorId = sessionUser ? `u_${sessionUser.id}` : rawReactorId;

    if (!Number.isInteger(commentId) || commentId <= 0) {
      return json({ error: 'Invalid comment id.' }, 400);
    }
    if (!ALLOWED_REACTION_SET.has(emoji)) {
      return json({ error: 'Unsupported reaction emoji.' }, 400);
    }
    if (!sessionUser && !/^[a-zA-Z0-9_-]{8,64}$/.test(reactorId)) {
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

  const author = sessionUser
    ? sessionUser.handle
    : String(payload.author || '').trim().slice(0, 40);
  const body = String(payload.body || '').trim().slice(0, 500);
  const userId = sessionUser ? sessionUser.id : null;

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
    .prepare('INSERT INTO comments (parent_id, user_id, author, body) VALUES (?, ?, ?, ?) RETURNING id, parent_id, user_id, author, body, created_at')
    .bind(resolvedParentId, userId, author, body)
    .first();

  return json({
    comment: {
      ...result,
      author_role: sessionUser ? sessionUser.group_name : null,
      reactions: [],
    },
  }, 201);
}

export async function onRequestPut({ request, env }) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }

  const id = Number(payload.id);
  if (!Number.isInteger(id) || id <= 0) {
    return json({ error: 'Invalid comment id.' }, 400);
  }

  const existing = await env.DB
    .prepare('SELECT id, user_id FROM comments WHERE id = ?')
    .bind(id)
    .first();
  if (!existing) {
    return json({ error: 'Comment not found.' }, 404);
  }

  const admin = await isAdmin(request, env);
  const sessionUser = await getSessionUser(request, env);
  const isOwner = Boolean(sessionUser && existing.user_id && existing.user_id === sessionUser.id);
  if (!admin && !isOwner) {
    return json({ error: sessionUser ? 'Forbidden.' : 'Unauthorized.' }, sessionUser ? 403 : 401);
  }

  const author = admin
    ? String(payload.author || '').trim().slice(0, 40)
    : sessionUser.handle;
  const body = String(payload.body || '').trim().slice(0, 500);

  if (!author || !body) {
    return json({ error: 'Name and comment are required.' }, 400);
  }

  const updated = await env.DB
    .prepare('UPDATE comments SET author = ?, body = ? WHERE id = ? RETURNING id, parent_id, user_id, author, body, created_at')
    .bind(author, body, id)
    .first();

  return json({ comment: updated });
}

export async function onRequestDelete({ request, env }) {
  const url = new URL(request.url);
  const id = Number(url.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return json({ error: 'Invalid comment id.' }, 400);
  }

  const existing = await env.DB
    .prepare('SELECT id, user_id FROM comments WHERE id = ?')
    .bind(id)
    .first();
  if (!existing) {
    return json({ error: 'Comment not found.' }, 404);
  }

  const admin = await isAdmin(request, env);
  const sessionUser = await getSessionUser(request, env);
  const isOwner = Boolean(sessionUser && existing.user_id && existing.user_id === sessionUser.id);
  if (!admin && !isOwner) {
    return json({ error: sessionUser ? 'Forbidden.' : 'Unauthorized.' }, sessionUser ? 403 : 401);
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM comment_reactions WHERE comment_id = ? OR comment_id IN (SELECT id FROM comments WHERE parent_id = ?)').bind(id, id),
    env.DB.prepare('DELETE FROM comments WHERE parent_id = ?').bind(id),
    env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(id),
  ]);
  return json({ deleted: id });
}
