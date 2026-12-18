export const ALLOWED_PAGE_SIZES = [5, 10, 15, 25, 50, 100, 500, 1000];
const ALLOWED_PAGE_SIZE_SET = new Set(ALLOWED_PAGE_SIZES);
export const DEFAULT_PAGE_SIZE = 15;

export function parsePageSize(raw) {
  const n = Number(raw);
  return ALLOWED_PAGE_SIZE_SET.has(n) ? n : DEFAULT_PAGE_SIZE;
}

export function parseCursor(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function fetchWallPage(db, { limit = DEFAULT_PAGE_SIZE, cursor = null, reactorId = '' } = {}) {
  const pageSize = parsePageSize(limit);
  const beforeId = parseCursor(cursor);

  const rootQuery = beforeId
    ? db.prepare(`
        SELECT c.id, c.parent_id, c.user_id,
               COALESCE(u.handle, c.author) AS author,
               CASE WHEN c.user_id IS NOT NULL THEN g.name ELSE NULL END AS author_role,
               c.body, c.created_at
        FROM comments c
        LEFT JOIN users u ON c.user_id = u.id
        LEFT JOIN user_groups g ON u.group_id = g.id
        WHERE c.parent_id IS NULL AND c.id < ?
        ORDER BY c.id DESC
        LIMIT ?
      `).bind(beforeId, pageSize + 1)
    : db.prepare(`
        SELECT c.id, c.parent_id, c.user_id,
               COALESCE(u.handle, c.author) AS author,
               CASE WHEN c.user_id IS NOT NULL THEN g.name ELSE NULL END AS author_role,
               c.body, c.created_at
        FROM comments c
        LEFT JOIN users u ON c.user_id = u.id
        LEFT JOIN user_groups g ON u.group_id = g.id
        WHERE c.parent_id IS NULL
        ORDER BY c.id DESC
        LIMIT ?
      `).bind(pageSize + 1);

  const [rootsRes, totalsRes] = await db.batch([
    rootQuery,
    db.prepare(`
      SELECT COUNT(*) AS total_comments,
             COALESCE(SUM(CASE WHEN parent_id IS NULL THEN 1 ELSE 0 END), 0) AS total_roots
      FROM comments
    `),
  ]);

  const rawRoots = rootsRes.results || [];
  const hasMore = rawRoots.length > pageSize;
  const roots = hasMore ? rawRoots.slice(0, pageSize) : rawRoots;
  const nextCursor = hasMore && roots.length ? roots[roots.length - 1].id : null;
  const totals = totalsRes.results?.[0] || {};

  if (!roots.length) {
    return {
      comments: [],
      page: {
        limit: pageSize,
        cursor: beforeId,
        next_cursor: null,
        has_more: false,
        total_roots: Number(totals.total_roots) || 0,
        total_comments: Number(totals.total_comments) || 0,
      },
    };
  }

  const maxRootId = roots[0].id;
  const minRootId = roots[roots.length - 1].id;
  const rootIdSet = new Set(roots.map((r) => r.id));

  const [repliesRes, reactionsRes] = await db.batch([
    db.prepare(`
      SELECT c.id, c.parent_id, c.user_id,
             COALESCE(u.handle, c.author) AS author,
             CASE WHEN c.user_id IS NOT NULL THEN g.name ELSE NULL END AS author_role,
             c.body, c.created_at
      FROM comments c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN user_groups g ON u.group_id = g.id
      WHERE c.parent_id BETWEEN ? AND ?
      ORDER BY c.id ASC
    `).bind(minRootId, maxRootId),
    db.prepare(`
      SELECT cr.comment_id, cr.emoji, COUNT(*) AS count,
             MAX(CASE WHEN cr.reactor_id = ? THEN 1 ELSE 0 END) AS mine
      FROM comment_reactions cr
      JOIN comments c ON cr.comment_id = c.id
      WHERE (c.parent_id IS NULL AND c.id BETWEEN ? AND ?)
         OR (c.parent_id BETWEEN ? AND ?)
      GROUP BY cr.comment_id, cr.emoji
      ORDER BY count DESC, cr.emoji ASC
    `).bind(reactorId, minRootId, maxRootId, minRootId, maxRootId),
  ]);

  const replies = (repliesRes.results || []).filter((r) => rootIdSet.has(r.parent_id));
  const reactionsByComment = {};
  for (const row of reactionsRes.results || []) {
    if (!reactionsByComment[row.comment_id]) reactionsByComment[row.comment_id] = [];
    reactionsByComment[row.comment_id].push({
      emoji: row.emoji,
      count: Number(row.count) || 0,
      mine: Boolean(row.mine),
    });
  }

  const comments = [...roots, ...replies].map((c) => ({
    ...c,
    parent_id: c.parent_id ?? null,
    user_id: c.user_id ?? null,
    author_role: c.author_role ?? null,
    reactions: reactionsByComment[c.id] || [],
  }));

  return {
    comments,
    page: {
      limit: pageSize,
      cursor: beforeId,
      next_cursor: nextCursor,
      has_more: hasMore,
      total_roots: Number(totals.total_roots) || 0,
      total_comments: Number(totals.total_comments) || 0,
    },
  };
}
