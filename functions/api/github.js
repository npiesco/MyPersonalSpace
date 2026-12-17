import { json } from '../../lib/api-helpers.js';

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function parseGithubHtml(html, username) {
  const blocks = html.split('<li ').slice(1).filter((b) => b.includes('itemprop="name codeRepository"'));
  return blocks.map((b) => {
    const name = b.match(/itemprop="name codeRepository"[^>]*>\s*([^<\s]+)/)?.[1]?.trim() || '';
    const descRaw = b.match(/itemprop="description"[^>]*>([\s\S]*?)<\/p>/)?.[1]?.replace(/<[^>]+>/g, '').trim() || '';
    const lang = b.match(/itemprop="programmingLanguage"[^>]*>([^<]+)</)?.[1]?.trim() || '';
    const starsRaw = b.match(/href="\/[^"]+\/stargazers"[^>]*>[\s\S]*?<\/svg>\s*([0-9,]+)/)?.[1] || '0';
    return {
      name,
      url: `https://github.com/${encodeURIComponent(username)}/${encodeURIComponent(name)}`,
      description: decodeEntities(descRaw),
      stars: Number(starsRaw.replace(/,/g, '')) || 0,
      language: decodeEntities(lang),
    };
  }).filter((r) => r.name);
}

async function fetchFromGithubHtml(username) {
  const all = [];
  for (let page = 1; page <= 2; page++) {
    const res = await fetch(
      `https://github.com/${encodeURIComponent(username)}?tab=repositories&type=source&page=${page}`,
      { headers: { 'user-agent': 'MyPersonalSpace', accept: 'text/html' } },
    );
    if (!res.ok) {
      if (page === 1) throw new Error(`GitHub HTML returned ${res.status}`);
      break;
    }
    const html = await res.text();
    const parsed = parseGithubHtml(html, username);
    all.push(...parsed);
    if (!html.includes(`page=${page + 1}`)) break;
  }
  const byName = new Map();
  for (const r of all) byName.set(r.name, r);
  return [...byName.values()]
    .sort((a, b) => b.stars - a.stars)
    .slice(0, 8);
}

export async function onRequestGet({ request, env }) {
  let username = 'npiesco';
  try {
    const row = await env.DB
      .prepare("SELECT value FROM settings WHERE key = 'github_username'")
      .first();
    if (row?.value) username = row.value.trim();
  } catch {
    // Use default username if setting isn't present yet
  }

  if (!/^[a-zA-Z0-9-]{1,39}$/.test(username)) {
    return json({ error: 'Invalid GitHub username.' }, 400);
  }

  const cacheUrl = new URL(request.url);
  cacheUrl.searchParams.set('u', username.toLowerCase());
  const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });
  const cache = typeof caches !== 'undefined' ? caches.default : null;

  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  const headers = {
    'user-agent': 'MyPersonalSpace',
    'accept': 'application/vnd.github+json',
  };
  if (env.GITHUB_TOKEN) {
    headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;
  }

  let repos = [];
  try {
    const res = await fetch(
      `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&type=owner`,
      { headers },
    );

    if (res.ok) {
      const raw = await res.json();
      repos = (Array.isArray(raw) ? raw : [])
        .filter((r) => !r.fork)
        .sort((a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0))
        .slice(0, 8)
        .map((r) => ({
          name: r.name,
          url: r.html_url,
          description: r.description || '',
          stars: r.stargazers_count || 0,
          language: r.language || '',
        }));
    } else if (res.status === 403 || res.status === 429) {
      repos = await fetchFromGithubHtml(username);
    } else {
      return json({ error: `GitHub API returned ${res.status}`, username, repos: [] }, 502);
    }
  } catch (err) {
    return json({ error: err.message, username, repos: [] }, 502);
  }

  const response = new Response(JSON.stringify({ username, repos }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=300, s-maxage=900',
    },
  });

  if (cache && repos.length) {
    await cache.put(cacheKey, response.clone());
  }

  return response;
}
