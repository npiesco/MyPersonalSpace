import { json, isAdmin, isSafeHttpUrl } from '../../lib/api-helpers.js';

const ALLOWED_TYPES = new Set(['person', 'link', 'youtube', 'x', 'linkedin', 'audio']);
const ALLOWED_SETTINGS = new Set([
  'display_name',
  'tagline',
  'mood',
  'bio',
  'avatar_url',
  'song_title',
  'song_url',
  'song_source',
  'fav_song_title',
  'fav_song_url',
  'comments_enabled',
  'github_username',
  'github_auto_top8'
]);

export async function onRequestPost({ request, env }) {
  if (!(await isAdmin(request, env))) {
    return json({ error: 'Unauthorized.' }, 401);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }

  // 1. Update profile settings / toggle comments
  if (payload.action === 'update_settings') {
    const entries = Object.entries(payload.settings || {}).filter(([k]) => ALLOWED_SETTINGS.has(k));
    if (!entries.length) return json({ error: 'No valid settings supplied.' }, 400);

    const stmts = [];
    for (const [key, rawVal] of entries) {
      const val = String(rawVal ?? '').trim().slice(0, 1000);
      if ((key === 'song_url' || key === 'fav_song_url' || key === 'avatar_url') && val !== '' && !isSafeHttpUrl(val, { allowRelative: true })) {
        return json({ error: `Invalid URL for ${key}.` }, 400);
      }
      if ((key === 'comments_enabled' || key === 'github_auto_top8') && val !== 'true' && val !== 'false') {
        return json({ error: `${key} must be true or false.` }, 400);
      }
      if (key === 'github_username' && val !== '' && !/^[a-zA-Z0-9-]{1,39}$/.test(val)) {
        return json({ error: 'Invalid GitHub username.' }, 400);
      }
      stmts.push(
        env.DB.prepare(
          'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
        ).bind(key, val)
      );
    }

    await env.DB.batch(stmts);
    return json({ ok: true });
  }

  // 2. Add or replace a Top 8 slot (1..8)
  if (payload.action === 'upsert_top8') {
    const slot = Number(payload.slot);
    const type = String(payload.type || '');
    const title = String(payload.title || '').trim().slice(0, 80);
    const url = String(payload.url || '').trim().slice(0, 500);
    const imageUrl = String(payload.image_url || '').trim().slice(0, 500);
    const note = String(payload.note || '').trim().slice(0, 140);

    if (!Number.isInteger(slot) || slot < 1 || slot > 8) {
      return json({ error: 'Slot must be 1 through 8.' }, 400);
    }
    if (!ALLOWED_TYPES.has(type)) {
      return json({ error: 'Invalid Top 8 type.' }, 400);
    }
    if (!title || !isSafeHttpUrl(url, { allowRelative: type === 'audio' })) {
      return json({ error: 'Title and valid URL are required.' }, 400);
    }
    if (imageUrl && !isSafeHttpUrl(imageUrl, { allowRelative: true })) {
      return json({ error: 'Invalid image URL.' }, 400);
    }

    await env.DB.prepare(`
      INSERT INTO top_eight (slot, type, title, url, image_url, note)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(slot) DO UPDATE SET
        type = excluded.type,
        title = excluded.title,
        url = excluded.url,
        image_url = excluded.image_url,
        note = excluded.note
    `).bind(slot, type, title, url, imageUrl, note).run();

    return json({ ok: true });
  }

  // 3. Clear a Top 8 slot
  if (payload.action === 'delete_top8') {
    const slot = Number(payload.slot);
    if (!Number.isInteger(slot) || slot < 1 || slot > 8) {
      return json({ error: 'Invalid slot.' }, 400);
    }
    await env.DB.prepare('DELETE FROM top_eight WHERE slot = ?').bind(slot).run();
    return json({ ok: true });
  }

  return json({ error: 'Unknown action.' }, 400);
}
