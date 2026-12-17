import { json, isAdmin } from '../../lib/api-helpers.js';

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

  const author = String(payload.author || '').trim().slice(0, 40);
  const body = String(payload.body || '').trim().slice(0, 500);

  if (!author || !body) {
    return json({ error: 'Name and comment are required.' }, 400);
  }

  const result = await env.DB
    .prepare('INSERT INTO comments (author, body) VALUES (?, ?) RETURNING id, author, body, created_at')
    .bind(author, body)
    .first();

  return json({ comment: result }, 201);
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

  await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(id).run();
  return json({ deleted: id });
}
