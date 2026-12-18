import {
  json,
  isAdmin,
  verifyAdminKeyValue,
  hashPassword,
  verifyPassword,
  createSessionCookie,
  clearSessionCookie,
  getSessionUser,
} from '../../lib/api-helpers.js';

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    handle: u.handle,
    email: u.email,
    approved: Boolean(u.approved),
    group_id: u.group_id,
    group_name: u.group_name,
    is_admin: u.group_name === 'Admin' || Boolean(u.is_admin),
  };
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const sessionUser = await getSessionUser(request, env);

  if (url.searchParams.get('users') === '1') {
    if (!(await isAdmin(request, env))) {
      return json({ error: 'Unauthorized.' }, 401);
    }
    const [usersRes, groupsRes] = await env.DB.batch([
      env.DB.prepare(`
        SELECT u.id, u.handle, u.email, u.approved, u.group_id, g.name AS group_name, u.created_at
        FROM users u
        JOIN user_groups g ON u.group_id = g.id
        ORDER BY u.id ASC
      `),
      env.DB.prepare('SELECT id, name, permissions FROM user_groups ORDER BY id ASC'),
    ]);

    return json({
      authenticated: Boolean(sessionUser),
      user: sessionUser,
      users: (usersRes.results || []).map((row) => ({
        ...row,
        approved: Number(row.approved) === 1,
      })),
      groups: groupsRes.results || [],
    });
  }

  return json({
    authenticated: Boolean(sessionUser),
    user: sessionUser,
  });
}

export async function onRequestPost({ request, env }) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }

  const action = String(payload.action || '').trim();

  if (action === 'logout') {
    return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie(request) });
  }

  if (action === 'register') {
    const handle = String(payload.handle || '').trim();
    const email = String(payload.email || '').trim().toLowerCase();
    const password = String(payload.password || '');
    const adminKey = String(payload.admin_key || '').trim();

    if (!/^[a-zA-Z0-9_.-]{2,30}$/.test(handle)) {
      return json({ error: 'Handle must be 2-30 characters (letters, numbers, _ . -).' }, 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
      return json({ error: 'Valid email is required.' }, 400);
    }
    if (password.length < 8 || password.length > 128) {
      return json({ error: 'Password must be 8-128 characters.' }, 400);
    }

    let roleName = 'User';
    if (adminKey) {
      if (!(await verifyAdminKeyValue(adminKey, env))) {
        return json({ error: 'Invalid Admin Key.' }, 401);
      }
      roleName = 'Admin';
    }

    const existing = await env.DB
      .prepare('SELECT id FROM users WHERE lower(email) = lower(?) OR lower(handle) = lower(?)')
      .bind(email, handle)
      .first();
    if (existing) {
      return json({ error: 'An account with that email or handle already exists.' }, 409);
    }

    const passwordHash = await hashPassword(password);
    const group = await env.DB
      .prepare('SELECT id, name FROM user_groups WHERE name = ?')
      .bind(roleName)
      .first();
    if (!group) {
      return json({ error: 'User group missing in database.' }, 500);
    }

    const inserted = await env.DB.prepare(`
      INSERT INTO users (handle, email, password_hash, approved, group_id)
      VALUES (?, ?, ?, 1, ?)
      RETURNING id, handle, email, approved, group_id
    `).bind(handle, email, passwordHash, group.id).first();

    const user = publicUser({ ...inserted, group_name: group.name });
    const cookie = await createSessionCookie(request, env, user.id);
    return json({ user }, 201, { 'set-cookie': cookie });
  }

  if (action === 'login') {
    const identifier = String(payload.identifier || payload.email || '').trim();
    const password = String(payload.password || '');

    if (!identifier || !password) {
      return json({ error: 'Email or handle and password are required.' }, 400);
    }

    const row = await env.DB.prepare(`
      SELECT u.id, u.handle, u.email, u.password_hash, u.approved, u.group_id, g.name AS group_name
      FROM users u
      JOIN user_groups g ON u.group_id = g.id
      WHERE lower(u.email) = lower(?) OR lower(u.handle) = lower(?)
      LIMIT 1
    `).bind(identifier, identifier).first();

    if (!row || !(await verifyPassword(password, row.password_hash))) {
      return json({ error: 'Invalid credentials.' }, 401);
    }

    if (Number(row.approved) !== 1) {
      return json({ error: 'Account is disabled or pending admin approval.' }, 403);
    }

    const user = publicUser(row);
    const cookie = await createSessionCookie(request, env, user.id);
    return json({ user }, 200, { 'set-cookie': cookie });
  }

  return json({ error: 'Unknown auth action.' }, 400);
}

export async function onRequestPatch({ request, env }) {
  if (!(await isAdmin(request, env))) {
    return json({ error: 'Unauthorized.' }, 401);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }

  const targetId = Number(payload.user_id);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return json({ error: 'Invalid user id.' }, 400);
  }

  const sessionUser = await getSessionUser(request, env);
  if (sessionUser && sessionUser.id === targetId && (payload.approved === false || payload.approved === 0)) {
    return json({ error: 'Cannot disable your own active admin account.' }, 400);
  }

  const updates = [];
  const binds = [];

  if (payload.approved !== undefined) {
    updates.push('approved = ?');
    binds.push(payload.approved ? 1 : 0);
  }
  if (payload.group_name !== undefined) {
    const grp = await env.DB
      .prepare('SELECT id FROM user_groups WHERE name = ?')
      .bind(String(payload.group_name))
      .first();
    if (!grp) return json({ error: 'Invalid group name.' }, 400);
    if (sessionUser && sessionUser.id === targetId && String(payload.group_name) !== 'Admin') {
      return json({ error: 'Cannot demote your own active admin account.' }, 400);
    }
    updates.push('group_id = ?');
    binds.push(grp.id);
  }

  if (!updates.length) {
    return json({ error: 'No changes requested.' }, 400);
  }

  binds.push(targetId);
  const updated = await env.DB.prepare(`
    UPDATE users SET ${updates.join(', ')}
    WHERE id = ?
    RETURNING id, handle, email, approved, group_id
  `).bind(...binds).first();

  if (!updated) {
    return json({ error: 'User not found.' }, 404);
  }

  return json({ ok: true, user: updated });
}
