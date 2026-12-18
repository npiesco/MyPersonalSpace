import { mount, update } from '/ui/runtime.js';
import { avatarDefinition } from '/ui/components/avatar/avatar.js';
import { badgeDefinition } from '/ui/components/badge/badge.js';
import { buttonDefinition } from '/ui/components/button/button.js';
import { cardDefinition } from '/ui/components/card/card.js';
import { drawerDefinition } from '/ui/components/drawer/drawer.js';
import { switchDefinition } from '/ui/components/switch/switch.js';
import { toastDefinition } from '/ui/components/toast/toast.js';

const $ = (sel) => document.querySelector(sel);

const ALLOWED_PAGE_SIZES = [5, 10, 15, 25, 50, 100, 500, 1000];
const DEFAULT_PAGE_SIZE = 15;

function getPageSize() {
  const saved = Number(localStorage.getItem('mypersonalspace_comments_limit'));
  return ALLOWED_PAGE_SIZES.includes(saved) ? saved : DEFAULT_PAGE_SIZE;
}

function setPageSize(limit) {
  if (ALLOWED_PAGE_SIZES.includes(limit)) {
    localStorage.setItem('mypersonalspace_comments_limit', String(limit));
  }
}

const state = {
  me: null,
  settings: {},
  top8: [],
  githubRepos: [],
  spotify: null,
  comments: [],
  commentsPage: {
    limit: getPageSize(),
    cursor: null,
    next_cursor: null,
    has_more: false,
    total_roots: 0,
    total_comments: 0,
  },
  cursorStack: [],
  adminUsers: [],
  adminGroups: [],
};

function canAdmin() {
  return Boolean(state.me?.is_admin || getAdminKey());
}

function adminHeaders(extra = {}) {
  const headers = { ...extra };
  const key = getAdminKey();
  if (key) headers['x-admin-key'] = key;
  return headers;
}

function getAdminKey() {
  return sessionStorage.getItem('mypersonalspace_admin_key') || '';
}

function setAdminKey(key) {
  if (key) sessionStorage.setItem('mypersonalspace_admin_key', key);
  else sessionStorage.removeItem('mypersonalspace_admin_key');
}

function isSafeHttpUrl(value, { allowRelative = false } = {}) {
  if (!value) return false;
  if (allowRelative && value.startsWith('/') && !value.startsWith('//')) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (child == null) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function parseYouTubeStart(raw) {
  if (!raw) return 0;
  if (/^\d+s?$/.test(raw)) return Number.parseInt(raw, 10) || 0;
  const m = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

function extractYouTubeEmbed(rawUrl) {
  try {
    const u = new URL(rawUrl);
    let id = '';
    if (u.hostname.includes('youtu.be')) id = u.pathname.slice(1);
    else if (u.pathname.startsWith('/shorts/')) id = u.pathname.split('/')[2];
    else if (u.pathname.startsWith('/embed/')) id = u.pathname.split('/')[2];
    else id = u.searchParams.get('v') || '';
    if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) return null;
    const start = parseYouTubeStart(u.searchParams.get('start') || u.searchParams.get('t') || '');
    return { id, start };
  } catch {
    return null;
  }
}

let twitterScriptLoaded = false;
function ensureTwitterWidgets() {
  if (twitterScriptLoaded) {
    window.twttr?.widgets?.load();
    return;
  }
  twitterScriptLoaded = true;
  const s = document.createElement('script');
  s.src = 'https://platform.twitter.com/widgets.js';
  s.async = true;
  document.body.appendChild(s);
}

// --- MOUNT VANILLA UI SINGLETONS ---

const toastHost = $('#toast-host');
const toastInstance = mount(toastDefinition, toastHost, {
  durationMs: 4000,
  message: 'Ready',
  triggerLabel: 'Notifications',
});

function showToast(message, durationMs = 4000) {
  toastInstance.update({ message, durationMs });
  toastInstance.show();
}

const avatarHost = $('#profile-avatar-host');
mount(avatarDefinition, avatarHost, {
  alt: 'Profile avatar',
  fallback: 'ME',
  src: '',
});

const onlineBadgeHost = $('#online-badge-host');
mount(badgeDefinition, onlineBadgeHost, {
  text: '● ONLINE NOW',
  variant: 'success',
});

const songSourceBadgeHost = $('#song-source-badge-host');
mount(badgeDefinition, songSourceBadgeHost, {
  text: 'MP3',
  variant: 'neutral',
});

const top8CountHost = $('#top8-count-host');
mount(badgeDefinition, top8CountHost, {
  text: '0 / 8',
  variant: 'neutral',
});

const commentsStateBadgeHost = $('#comments-state-badge-host');
mount(badgeDefinition, commentsStateBadgeHost, {
  text: 'Open',
  variant: 'success',
});

const commentCountHost = $('#comment-count-host');
mount(badgeDefinition, commentCountHost, {
  text: '0',
  variant: 'neutral',
});

const vanillaUiBadgeHost = $('#vanilla-ui-badge-host');
mount(badgeDefinition, vanillaUiBadgeHost, {
  text: 'Built with Vanilla UI',
  variant: 'neutral',
});

// Account Drawer + Buttons
const authDrawerBody = $('#auth-drawer-body');
const authDrawerHost = $('#auth-drawer-host');
const authDrawer = mount(drawerDefinition, authDrawerHost, {
  title: 'Account',
  body: authDrawerBody,
});

const loginSubmitHost = $('#login-submit-host');
mount(buttonDefinition, loginSubmitHost, { label: 'Sign In', disabled: false });
loginSubmitHost.addEventListener('vui:button-click', () => {
  $('#login-form').requestSubmit();
});

const registerSubmitHost = $('#register-submit-host');
mount(buttonDefinition, registerSubmitHost, { label: 'Create Account', disabled: false });
registerSubmitHost.addEventListener('vui:button-click', () => {
  $('#register-form').requestSubmit();
});

const logoutBtnHost = $('#logout-btn-host');
mount(buttonDefinition, logoutBtnHost, { label: 'Sign Out', disabled: false });
logoutBtnHost.addEventListener('vui:button-click', () => logoutAccount());

// Admin Drawer + Switches inside drawer body
const adminDrawerBody = $('#admin-drawer-body');
const adminDrawerHost = $('#admin-drawer-host');
const adminDrawer = mount(drawerDefinition, adminDrawerHost, {
  title: 'Admin Controls',
  body: adminDrawerBody,
});

const commentsSwitchHost = $('#comments-switch-host');
mount(switchDefinition, commentsSwitchHost, {
  checked: true,
  disabled: false,
  label: 'Allow visitor comments',
  name: 'comments_enabled',
  value: 'true',
});

const githubAutoSwitchHost = $('#github-auto-switch-host');
mount(switchDefinition, githubAutoSwitchHost, {
  checked: true,
  disabled: false,
  label: 'Auto-fill slot #4 with top starred GitHub repo',
  name: 'github_auto_top8',
  value: 'true',
});

// Mobile navigation hamburger menu
const navMenuToggle = $('#nav-menu-toggle');
const primaryNav = $('#primary-nav');

function closeMobileNav() {
  if (!navMenuToggle || !primaryNav) return;
  primaryNav.classList.remove('is-open');
  navMenuToggle.setAttribute('aria-expanded', 'false');
}

if (navMenuToggle && primaryNav) {
  navMenuToggle.addEventListener('click', () => {
    const isOpen = primaryNav.classList.toggle('is-open');
    navMenuToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });
  primaryNav.addEventListener('click', (e) => {
    if (e.target.closest('a')) closeMobileNav();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMobileNav();
  });
  window.matchMedia('(min-width: 781px)').addEventListener('change', (e) => {
    if (e.matches) closeMobileNav();
  });
}

// Vanilla UI Buttons
const adminToggleHost = $('#admin-toggle-host');
mount(buttonDefinition, adminToggleHost, { label: 'Admin', disabled: false });
adminToggleHost.addEventListener('vui:button-click', () => {
  closeMobileNav();
  $('#admin-key-input').value = getAdminKey();
  renderAdminStatus();
  if (canAdmin()) loadAdminUsers();
  adminDrawer.open();
});

const commentSubmitHost = $('#comment-submit-host');
mount(buttonDefinition, commentSubmitHost, { label: 'Post Comment', disabled: false });
commentSubmitHost.addEventListener('vui:button-click', () => {
  $('#comment-form').requestSubmit();
});

const saveSettingsHost = $('#save-settings-host');
mount(buttonDefinition, saveSettingsHost, { label: 'Save Profile Settings', disabled: false });
saveSettingsHost.addEventListener('vui:button-click', () => {
  $('#settings-form').requestSubmit();
});

const saveTop8Host = $('#save-top8-host');
mount(buttonDefinition, saveTop8Host, { label: 'Save Slot', disabled: false });
saveTop8Host.addEventListener('vui:button-click', () => {
  $('#top8-form').requestSubmit();
});

const clearTop8Host = $('#clear-top8-host');
mount(buttonDefinition, clearTop8Host, { label: 'Clear Slot', disabled: false });
clearTop8Host.addEventListener('vui:button-click', async () => {
  const slot = Number($('#top8-form').elements.slot.value);
  try {
    await adminPost({ action: 'delete_top8', slot });
    showToast(`Cleared Top 8 slot #${slot}`);
    await loadAll();
  } catch (err) {
    showToast(err.message);
  }
});

// --- RENDERERS ---

function extractSpotifyEmbed(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!u.hostname.endsWith('spotify.com')) return null;
    const parts = u.pathname.split('/').filter(Boolean);
    const kindIdx = parts.findIndex((p) => p === 'track' || p === 'playlist' || p === 'album');
    if (kindIdx === -1) return null;
    const kind = parts[kindIdx];
    const id = parts[kindIdx + 1];
    return /^[a-zA-Z0-9]{10,40}$/.test(id || '') ? { kind, id } : null;
  } catch {
    return null;
  }
}

function renderSongPlayer() {
  const s = state.settings;
  const sp = state.spotify;
  const audio = $('#profile-audio');
  const spotifyWrap = $('#spotify-player-wrap');
  const songTitle = $('#song-title');
  const songHint = $('#song-hint');

  spotifyWrap.replaceChildren();
  spotifyWrap.hidden = true;

  if (sp?.configured && sp.track && /^[a-zA-Z0-9]{10,40}$/.test(sp.track.id)) {
    const t = sp.track;
    const isNow = sp.source === 'now_playing';
    update(songSourceBadgeHost, {
      text: isNow ? '● NOW PLAYING' : '★ TOP FAV',
      variant: isNow ? 'success' : 'warning',
    });
    songTitle.textContent = `${t.title} — ${t.artist}`;

    const embed = el('iframe', {
      className: 'spotify-embed',
      src: `https://open.spotify.com/embed/track/${t.id}?utm_source=generator`,
      title: `${t.title} — ${t.artist}`,
      allow: 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture',
      loading: 'lazy',
    });
    spotifyWrap.append(embed);
    spotifyWrap.hidden = false;

    if (t.preview_url && isSafeHttpUrl(t.preview_url)) {
      if (audio.getAttribute('src') !== t.preview_url) audio.src = t.preview_url;
      audio.hidden = false;
      songHint.textContent = isNow
        ? 'Live from Spotify Now Playing (+ 30s audio preview).'
        : 'Showing #1 favorite track.';
    } else {
      audio.removeAttribute('src');
      audio.hidden = true;
      songHint.textContent = isNow
        ? 'Live from Spotify Now Playing.'
        : 'Showing #1 favorite track.';
    }
    return;
  }

  // Manual Spotify track/playlist/album URL from D1 song_url (or synced by discord-spotify-sync)
  const effectiveUrl = s.song_url || s.fav_song_url || '';
  const effectiveTitle = s.song_title || s.fav_song_title || '';
  const isSyncedNow = s.song_source === 'now_playing';
  const isSyncedFav = s.song_source === 'top_fav';

  const manualSpotify = effectiveUrl ? extractSpotifyEmbed(effectiveUrl) : null;
  if (manualSpotify) {
    update(songSourceBadgeHost, {
      text: isSyncedNow ? '● NOW PLAYING' : isSyncedFav ? '★ TOP FAV' : 'SPOTIFY',
      variant: isSyncedNow ? 'success' : isSyncedFav ? 'warning' : 'success',
    });
    songTitle.textContent = effectiveTitle || 'Spotify Embed';
    const embed = el('iframe', {
      className: 'spotify-embed',
      src: `https://open.spotify.com/embed/${manualSpotify.kind}/${manualSpotify.id}?utm_source=generator`,
      title: effectiveTitle || 'Spotify player',
      allow: 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture',
      loading: 'lazy',
    });
    spotifyWrap.append(embed);
    spotifyWrap.hidden = false;
    audio.removeAttribute('src');
    audio.hidden = true;
    songHint.textContent = isSyncedNow
      ? 'Live from Spotify via Discord presence.'
      : isSyncedFav
        ? 'Showing #1 favorite track (no live Spotify activity).'
        : '';
    return;
  }

  // Fallback to D1 MP3 / audio preview setting
  update(songSourceBadgeHost, {
    text: isSyncedNow ? '● NOW PLAYING' : effectiveUrl ? 'AUDIO' : 'UNSET',
    variant: isSyncedNow ? 'success' : 'neutral',
  });
  songTitle.textContent = effectiveTitle || 'No profile song set';
  if (effectiveUrl && isSafeHttpUrl(effectiveUrl, { allowRelative: true })) {
    if (audio.getAttribute('src') !== effectiveUrl) audio.src = effectiveUrl;
    audio.hidden = false;
    songHint.textContent = 'Press play to listen.';
  } else {
    audio.removeAttribute('src');
    audio.hidden = true;
    songHint.textContent = 'Paste a Spotify track/playlist URL or MP3 URL in Admin Controls.';
  }
}

function buildSafeLinkedFragment(rawText) {
  const frag = document.createDocumentFragment();
  const text = String(rawText || '');
  const re = /<a\b[^>]*href=(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]*?)<\/a>|(https?:\/\/[^\s<>"')]+)/gi;
  let lastIdx = 0;
  let m;

  while ((m = re.exec(text)) !== null) {
    if (m.index > lastIdx) {
      frag.append(document.createTextNode(text.slice(lastIdx, m.index)));
    }
    const anchorHref = (m[1] || m[2] || '').trim();
    const anchorLabel = m[3];
    const bareUrl = m[4] || '';

    if (anchorHref) {
      if (isSafeHttpUrl(anchorHref)) {
        frag.append(el('a', {
          href: anchorHref,
          target: '_blank',
          rel: 'noopener noreferrer',
        }, anchorLabel || anchorHref));
      } else {
        frag.append(document.createTextNode(m[0]));
      }
    } else if (bareUrl) {
      const cleaned = bareUrl.replace(/[.,;!?]+$/, '');
      const trailing = bareUrl.slice(cleaned.length);
      if (isSafeHttpUrl(cleaned)) {
        frag.append(el('a', {
          href: cleaned,
          target: '_blank',
          rel: 'noopener noreferrer',
        }, cleaned));
        if (trailing) frag.append(document.createTextNode(trailing));
      } else {
        frag.append(document.createTextNode(bareUrl));
      }
    }
    lastIdx = re.lastIndex;
  }

  if (lastIdx < text.length) {
    frag.append(document.createTextNode(text.slice(lastIdx)));
  }
  return frag;
}

function renderProfile() {
  const s = state.settings;
  const displayName = s.display_name || 'MyPersonalSpace';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || 'ME';

  $('#display-name').textContent = displayName;
  $('#tagline').textContent = s.tagline || '';
  $('#mood').textContent = s.mood || '';
  $('#bio').replaceChildren(buildSafeLinkedFragment(s.bio || ''));

  const avatarSrc = isSafeHttpUrl(s.avatar_url, { allowRelative: true })
    ? s.avatar_url
    : '/img/avatar.jpg';
  update(avatarHost, {
    alt: displayName,
    fallback: initials,
    src: avatarSrc,
  });

  renderSongPlayer();

  // Comments & GitHub auto-fill toggles
  const commentsEnabled = s.comments_enabled === 'true';
  $('#comment-form').hidden = !commentsEnabled;
  $('#comments-closed-msg').hidden = commentsEnabled;
  update(commentsStateBadgeHost, {
    text: commentsEnabled ? 'Open' : 'Off',
    variant: commentsEnabled ? 'success' : 'warning',
  });
  update(commentsSwitchHost, { checked: commentsEnabled });

  const githubAuto = s.github_auto_top8 !== 'false';
  update(githubAutoSwitchHost, { checked: githubAuto });

  // Sync admin profile form inputs
  const form = $('#settings-form');
  for (const field of ['display_name', 'tagline', 'mood', 'bio', 'avatar_url', 'github_username', 'song_title', 'song_url', 'fav_song_title', 'fav_song_url']) {
    if (form.elements[field]) form.elements[field].value = s[field] || '';
  }
}

function badgeVariantForType(type) {
  switch (type) {
    case 'youtube': return 'danger';
    case 'audio': return 'success';
    case 'x':
    case 'linkedin': return 'warning';
    default: return 'neutral';
  }
}

function buildTop8CardBody(item) {
  const frag = document.createDocumentFragment();
  const safeUrl = isSafeHttpUrl(item.url, { allowRelative: item.type === 'audio' }) ? item.url : null;
  const safeImg = isSafeHttpUrl(item.image_url, { allowRelative: true }) ? item.image_url : null;

  if (item.type === 'github') {
    const owner = encodeURIComponent(item.owner || 'npiesco');
    const repo = encodeURIComponent(item.title || '');
    const ogImg = `https://opengraph.githubassets.com/1/${owner}/${repo}`;
    const thumb = el('img', { className: 'top8-thumb wide', src: ogImg, alt: item.title, loading: 'lazy' });
    frag.append(safeUrl
      ? el('a', { href: safeUrl, target: '_blank', rel: 'noopener noreferrer' }, thumb)
      : thumb);
    if (item.description) {
      frag.append(el('p', { className: 'github-desc' }, item.description));
    }
    if (safeUrl) {
      frag.append(el('a', {
        className: 'top8-link',
        href: safeUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
      }, 'View on GitHub ↗'));
    }
    return frag;
  }

  if (item.type === 'youtube') {
    const yt = safeUrl ? extractYouTubeEmbed(safeUrl) : null;
    if (yt) {
      const embedUrl = yt.start > 0
        ? `https://www.youtube-nocookie.com/embed/${yt.id}?start=${yt.start}`
        : `https://www.youtube-nocookie.com/embed/${yt.id}`;
      frag.append(el('iframe', {
        className: 'top8-embed',
        src: embedUrl,
        title: item.title,
        loading: 'lazy',
        allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
        allowfullscreen: '',
      }));
    }
  } else if (item.type === 'audio' && safeUrl) {
    frag.append(el('audio', {
      className: 'top8-audio',
      controls: '',
      preload: 'none',
      src: safeUrl,
    }));
  } else if (item.type === 'x' && safeUrl) {
    frag.append(el('blockquote', {
      className: 'twitter-tweet',
      'data-dnt': 'true',
    }, el('a', { href: safeUrl, target: '_blank', rel: 'noopener noreferrer' }, 'View X post')));
  } else if (item.type === 'linkedin' && safeUrl) {
    if (safeUrl.includes('linkedin.com/embed/feed/update/')) {
      frag.append(el('iframe', {
        className: 'top8-embed',
        src: safeUrl,
        title: item.title,
        loading: 'lazy',
        sandbox: 'allow-scripts allow-same-origin allow-popups',
      }));
    } else {
      const isProfile = safeUrl.includes('/in/');
      const thumbSrc = safeImg || '/img/linkedin.svg';
      const thumb = el('img', { className: 'top8-thumb', src: thumbSrc, alt: item.title, loading: 'lazy' });
      const card = el('div', { className: 'linkedin-card' },
        el('span', { className: 'linkedin-card-label' }, isProfile ? 'LinkedIn Profile' : 'LinkedIn Post'),
        el('a', { href: safeUrl, target: '_blank', rel: 'noopener noreferrer' }, thumb),
        el('a', { className: 'top8-link', href: safeUrl, target: '_blank', rel: 'noopener noreferrer' }, 'View on LinkedIn ↗'),
      );
      frag.append(card);
    }
  } else if (safeImg) {
    const thumb = el('img', { className: 'top8-thumb', src: safeImg, alt: item.title, loading: 'lazy' });
    frag.append(safeUrl
      ? el('a', { href: safeUrl, target: '_blank', rel: 'noopener noreferrer' }, thumb)
      : thumb);
  }

  if (safeUrl && item.type !== 'linkedin') {
    frag.append(el('a', {
      className: 'top8-link',
      href: safeUrl,
      target: '_blank',
      rel: 'noopener noreferrer',
    }, 'Open link ↗'));
  }

  return frag;
}

function mergedTop8Items() {
  const bySlot = new Map();
  for (const item of state.top8) {
    bySlot.set(item.slot, item);
  }

  const githubAuto = state.settings.github_auto_top8 !== 'false';
  if (githubAuto && state.githubRepos.length && !bySlot.has(4)) {
    const repo = state.githubRepos[0];
    bySlot.set(4, {
      slot: 4,
      type: 'github',
      owner: state.settings.github_username || 'npiesco',
      title: repo.name,
      url: repo.url,
      description: repo.description,
      stars: repo.stars,
      note: repo.language || 'GitHub Repo',
      auto: true,
    });
  }

  return [...bySlot.values()].sort((a, b) => a.slot - b.slot);
}

function renderTop8() {
  const grid = $('#top8-grid');
  grid.replaceChildren();
  const items = mergedTop8Items();
  update(top8CountHost, { text: `${items.length} / 8`, variant: 'neutral' });

  if (!items.length) {
    grid.append(el('p', { className: 'muted' }, 'No Top 8 items yet. Open Admin to add up to 8!'));
    return;
  }

  let hasX = false;
  for (const item of items) {
    if (item.type === 'x') hasX = true;
    const host = el('div', { className: 'top8-card-host' });
    grid.append(host);

    const isGithub = item.type === 'github';
    mount(cardDefinition, host, {
      eyebrow: isGithub ? `Slot #${item.slot} • GitHub` : `Slot #${item.slot}`,
      badge: isGithub
        ? { text: `★ ${item.stars}`, variant: 'warning' }
        : { text: item.type.toUpperCase(), variant: badgeVariantForType(item.type) },
      title: item.title,
      body: buildTop8CardBody(item),
      meta: item.note || '',
    });
  }
  if (hasX) ensureTwitterWidgets();
}

const ALLOWED_REACTIONS = ['👍', '👎', '❤️', '😂', '😮', '😢', '😡', '🔥'];

function getReactorId() {
  const storageKey = 'mypersonalspace_reactor_id';
  let id = localStorage.getItem(storageKey) || '';
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
    id = (crypto.randomUUID ? crypto.randomUUID() : `v_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`);
    localStorage.setItem(storageKey, id);
  }
  return id;
}

let editingCommentId = null;
let openReactPickerId = null;
let replyingTo = null; // { rootId, targetId, targetAuthor }

function renderAuthUI() {
  const navHost = $('#auth-nav-host');
  navHost.replaceChildren();

  const me = state.me;
  if (me) {
    navHost.append(el('span', { className: 'auth-nav-handle' }, `@${me.handle}`));
    const acctBtnHost = el('div');
    navHost.append(acctBtnHost);
    mount(buttonDefinition, acctBtnHost, { label: 'Account', disabled: false });
    acctBtnHost.addEventListener('vui:button-click', () => {
      closeMobileNav();
      authDrawer.open();
    });

    $('#account-signed-in').hidden = false;
    $('#account-forms').hidden = true;
    $('#account-summary').textContent = `Signed in as @${me.handle} (${me.email}) - Role: ${me.group_name}`;
  } else {
    const signInBtnHost = el('div');
    navHost.append(signInBtnHost);
    mount(buttonDefinition, signInBtnHost, { label: 'Sign In', disabled: false });
    signInBtnHost.addEventListener('vui:button-click', () => {
      closeMobileNav();
      authDrawer.open();
    });

    $('#account-signed-in').hidden = true;
    $('#account-forms').hidden = false;
  }

  const commentForm = $('#comment-form');
  const authorInput = commentForm.elements.author;
  const postingAs = $('#posting-as-banner');
  if (me) {
    authorInput.hidden = true;
    authorInput.required = false;
    authorInput.value = me.handle;
    postingAs.hidden = false;
    postingAs.textContent = `Posting as @${me.handle} (${me.group_name})`;
  } else {
    authorInput.hidden = false;
    authorInput.required = true;
    if (authorInput.value && state.comments.every((c) => c.author !== authorInput.value)) {
      // keep whatever guest typed
    }
    postingAs.hidden = true;
    postingAs.textContent = '';
  }

  renderAdminStatus();
}

function renderAdminStatus() {
  const statusEl = $('#admin-auth-status');
  if (!statusEl) return;
  if (state.me?.is_admin) {
    statusEl.textContent = `Authorized via Admin session (@${state.me.handle}).`;
  } else if (getAdminKey()) {
    statusEl.textContent = 'Using session Admin Key.';
  } else {
    statusEl.textContent = 'Sign in with an Admin account or paste your Admin Key below.';
  }
}

function renderAdminUsers() {
  const list = $('#admin-users-list');
  if (!list) return;
  list.replaceChildren();
  if (!canAdmin()) {
    list.append(el('p', { className: 'muted' }, 'Sign in as Admin or enter Admin Key to manage accounts.'));
    return;
  }
  if (!state.adminUsers.length) {
    list.append(el('p', { className: 'muted' }, 'No registered accounts yet.'));
    return;
  }

  for (const u of state.adminUsers) {
    const roleSelect = el('select', { 'aria-label': `Role for ${u.handle}` },
      ...(state.adminGroups.length ? state.adminGroups : [{ name: 'User' }, { name: 'Admin' }]).map((g) => {
        const opt = el('option', { value: g.name }, g.name);
        if (g.name === u.group_name) opt.selected = true;
        return opt;
      }),
    );
    roleSelect.addEventListener('change', (e) => {
      updateUserAccount(u.id, { group_name: e.target.value });
    });

    const approvedCheckbox = el('input', { type: 'checkbox' });
    approvedCheckbox.checked = Boolean(u.approved);
    approvedCheckbox.addEventListener('change', (e) => {
      updateUserAccount(u.id, { approved: e.target.checked });
    });

    const approvedLabel = el('label', { className: 'admin-user-controls' },
      approvedCheckbox,
      el('span', {}, 'Approved'),
    );

    list.append(el('div', { className: 'admin-user-row' },
      el('div', {}, el('strong', {}, `@${u.handle}`), ` (${u.email})`),
      el('div', { className: 'admin-user-controls' }, roleSelect, approvedLabel),
    ));
  }
}

function renderSingleCommentNode(c, { isReply, rootId, adminActive, commentsEnabled }) {
  const isOwner = Boolean(state.me && c.user_id && c.user_id === state.me.id);
  const canModify = Boolean(adminActive || isOwner);
  const isEditing = canModify && editingCommentId === c.id;
  const editHost = canModify && !isEditing
    ? el('div', { className: 'comment-action-host' })
    : null;
  const delHost = canModify
    ? el('div', { className: 'danger-btn-host comment-action-host' })
    : null;
  const actionsWrap = canModify
    ? el('div', { className: 'comment-actions' }, editHost, delHost)
    : null;

  let bodyNode;
  let saveEditHost = null;
  let cancelEditHost = null;
  let editForm = null;

  if (isEditing) {
    const authorInput = adminActive
      ? el('input', {
        name: 'author',
        maxlength: '40',
        required: '',
        value: c.author,
      })
      : el('input', { type: 'hidden', name: 'author', value: c.author });
    const bodyInput = el('textarea', {
      name: 'body',
      maxlength: '500',
      rows: '3',
      required: '',
    }, c.body);
    saveEditHost = el('div', { className: 'comment-action-host' });
    cancelEditHost = el('div', { className: 'comment-action-host' });
    editForm = el('form', { className: 'comment-edit-form stack' },
      authorInput,
      bodyInput,
      el('div', { className: 'row' }, saveEditHost, cancelEditHost),
    );
    bodyNode = editForm;
  } else {
    bodyNode = el('p', { className: 'comment-body' }, c.body);
  }

  // Reactions + Reply bar
  const reactions = Array.isArray(c.reactions) ? c.reactions : [];
  const pills = reactions
    .filter((r) => r.count > 0)
    .map((r) => {
      const btn = el('button', {
        type: 'button',
        className: r.mine ? 'react-pill active' : 'react-pill',
        title: `Toggle ${r.emoji}`,
      },
      el('span', {}, r.emoji),
      el('span', { className: 'react-count' }, String(r.count)));
      btn.addEventListener('click', () => toggleReaction(c.id, r.emoji));
      return btn;
    });

  let reactToggleBtn = null;
  let replyBtn = null;
  let pickerEl = null;

  if (commentsEnabled) {
    reactToggleBtn = el('button', {
      type: 'button',
      className: 'wall-mini-btn react-toggle-btn',
      'aria-expanded': openReactPickerId === c.id ? 'true' : 'false',
    }, 'React +');
    reactToggleBtn.addEventListener('click', () => {
      openReactPickerId = openReactPickerId === c.id ? null : c.id;
      renderComments();
    });

    replyBtn = el('button', {
      type: 'button',
      className: 'wall-mini-btn reply-toggle-btn',
    }, 'Reply');
    replyBtn.addEventListener('click', () => {
      replyingTo = (replyingTo && replyingTo.rootId === rootId && replyingTo.targetId === c.id)
        ? null
        : { rootId, targetId: c.id, targetAuthor: c.author };
      openReactPickerId = null;
      renderComments();
    });

    if (openReactPickerId === c.id) {
      const mineSet = new Set(reactions.filter((r) => r.mine).map((r) => r.emoji));
      pickerEl = el('div', { className: 'react-picker' },
        ...ALLOWED_REACTIONS.map((emoji) => {
          const btn = el('button', {
            type: 'button',
            className: mineSet.has(emoji) ? 'react-choice active' : 'react-choice',
            'aria-label': `React with ${emoji}`,
          }, emoji);
          btn.addEventListener('click', () => toggleReaction(c.id, emoji));
          return btn;
        }),
      );
    }
  }

  const footer = el('div', { className: 'comment-footer' },
    el('div', { className: 'comment-reactions-row' }, ...pills, reactToggleBtn, replyBtn),
    pickerEl,
  );

  const roleTag = c.author_role
    ? el('span', { className: c.author_role === 'Admin' ? 'comment-role-tag' : 'comment-role-tag user' }, c.author_role)
    : null;

  const row = el('article', {
    className: isReply ? 'comment-item comment-reply' : 'comment-item',
    'data-comment-id': String(c.id),
  },
  el('div', { className: 'comment-author' }, c.user_id ? `@${c.author}` : c.author, roleTag),
  el('div', { className: 'comment-content' },
    el('div', { className: 'comment-meta' },
      el('span', {}, c.created_at),
      actionsWrap,
    ),
    bodyNode,
    footer,
  ));

  return {
    row,
    setup: () => {
      if (editHost) {
        mount(buttonDefinition, editHost, { label: 'Edit', disabled: false });
        editHost.addEventListener('vui:button-click', () => {
          editingCommentId = c.id;
          renderComments();
        });
      }
      if (delHost) {
        mount(buttonDefinition, delHost, { label: 'Delete', disabled: false });
        delHost.addEventListener('vui:button-click', () => deleteComment(c.id));
      }
      if (isEditing && editForm && saveEditHost && cancelEditHost) {
        mount(buttonDefinition, saveEditHost, { label: 'Save', disabled: false });
        mount(buttonDefinition, cancelEditHost, { label: 'Cancel', disabled: false });
        saveEditHost.addEventListener('vui:button-click', () => editForm.requestSubmit());
        cancelEditHost.addEventListener('vui:button-click', () => {
          editingCommentId = null;
          renderComments();
        });
        editForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.currentTarget.elements;
          await updateComment(c.id, f.author.value, f.body.value);
        });
      }
    },
  };
}

function renderPagination() {
  const p = state.commentsPage;
  const pageNum = state.cursorStack.length + 1;
  const rootsOnPage = state.comments.filter((c) => c.parent_id == null).length;
  const hasPrev = state.cursorStack.length > 0;
  const hasNext = Boolean(p.has_more && p.next_cursor);

  const sizeSelect = $('#comments-page-size');
  if (sizeSelect) sizeSelect.value = String(p.limit || DEFAULT_PAGE_SIZE);

  const summary = p.total_roots > 0
    ? `Page ${pageNum} - ${rootsOnPage} of ${p.total_roots} threads (${p.total_comments} total)`
    : '0 comments';

  $('#comments-page-info').textContent = summary;
  $('#comments-page-info-bottom').textContent = summary;
  $('#comments-prev-btn').disabled = !hasPrev;
  $('#comments-prev-btn-bottom').disabled = !hasPrev;
  $('#comments-next-btn').disabled = !hasNext;
  $('#comments-next-btn-bottom').disabled = !hasNext;
  $('#wall-pager-bottom').hidden = state.comments.length === 0 && !hasPrev && !hasNext;
}

function renderComments() {
  const list = $('#comments-list');
  list.replaceChildren();
  const totalComments = Number(state.commentsPage?.total_comments ?? state.comments.length);
  update(commentCountHost, { text: String(totalComments), variant: 'neutral' });
  renderPagination();

  if (!state.comments.length) {
    list.append(el('p', { className: 'muted' }, 'No comments yet. Be the first!'));
    return;
  }

  const adminActive = canAdmin();
  const commentsEnabled = state.settings.comments_enabled === 'true';

  const roots = [];
  const repliesByRoot = new Map();
  for (const c of state.comments) {
    if (c.parent_id == null) {
      roots.push(c);
    } else {
      if (!repliesByRoot.has(c.parent_id)) repliesByRoot.set(c.parent_id, []);
      repliesByRoot.get(c.parent_id).push(c);
    }
  }

  for (const root of roots) {
    const thread = el('div', { className: 'comment-thread' });
    const rootView = renderSingleCommentNode(root, {
      isReply: false,
      rootId: root.id,
      adminActive,
      commentsEnabled,
    });
    thread.append(rootView.row);

    const replies = (repliesByRoot.get(root.id) || []).slice().sort((a, b) => a.id - b.id);
    const isReplyingHere = commentsEnabled && replyingTo && replyingTo.rootId === root.id;
    const replySetups = [];
    let replyForm = null;
    let replySubmitHost = null;
    let replyCancelHost = null;

    if (replies.length || isReplyingHere) {
      const repliesBox = el('div', { className: 'comment-replies' });
      for (const rep of replies) {
        const repView = renderSingleCommentNode(rep, {
          isReply: true,
          rootId: root.id,
          adminActive,
          commentsEnabled,
        });
        repliesBox.append(repView.row);
        replySetups.push(repView.setup);
      }

      if (isReplyingHere) {
        const prefill = replyingTo.targetId !== root.id ? `@${replyingTo.targetAuthor} ` : '';
        const authorInput = state.me
          ? el('input', { type: 'hidden', name: 'author', value: state.me.handle })
          : el('input', {
            name: 'author',
            maxlength: '40',
            placeholder: 'Your name',
            required: '',
          });
        const bodyInput = el('textarea', {
          name: 'body',
          maxlength: '500',
          rows: '2',
          placeholder: `Reply to ${replyingTo.targetAuthor}...`,
          required: '',
        }, prefill);
        replySubmitHost = el('div', { className: 'comment-action-host' });
        replyCancelHost = el('div', { className: 'comment-action-host' });
        const labelText = state.me
          ? `Replying to ${replyingTo.targetAuthor} as @${state.me.handle}`
          : `Replying to ${replyingTo.targetAuthor}`;
        replyForm = el('form', { className: 'comment-reply-form stack' },
          el('div', { className: 'reply-target-label' }, labelText),
          authorInput,
          bodyInput,
          el('div', { className: 'row' }, replySubmitHost, replyCancelHost),
        );
        repliesBox.append(replyForm);
      }

      thread.append(repliesBox);
    }

    list.append(thread);
    rootView.setup();
    for (const fn of replySetups) fn();

    if (replyForm && replySubmitHost && replyCancelHost) {
      mount(buttonDefinition, replySubmitHost, { label: 'Post Reply', disabled: false });
      mount(buttonDefinition, replyCancelHost, { label: 'Cancel', disabled: false });
      replySubmitHost.addEventListener('vui:button-click', () => replyForm.requestSubmit());
      replyCancelHost.addEventListener('vui:button-click', () => {
        replyingTo = null;
        renderComments();
      });
      replyForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.currentTarget.elements;
        await submitReply(root.id, f.author.value, f.body.value, replySubmitHost);
      });
    }
  }
}

// --- API CALLS ---

async function loadAll() {
  const limit = state.commentsPage.limit || getPageSize();
  const qs = new URLSearchParams({
    limit: String(limit),
    rid: getReactorId(),
  });
  if (state.commentsPage.cursor) qs.set('cursor', String(state.commentsPage.cursor));

  const [profRes, ghRes, spRes] = await Promise.all([
    fetch(`/api/profile?${qs.toString()}`),
    fetch('/api/github').catch(() => null),
    fetch('/api/spotify').catch(() => null),
  ]);
  if (!profRes.ok) throw new Error('Failed to load profile');

  const data = await profRes.json();
  state.me = data.me || null;
  state.settings = data.settings || {};
  state.top8 = data.top8 || [];
  state.comments = data.comments || [];
  if (data.comments_page) {
    state.commentsPage = data.comments_page;
  }

  if (ghRes && ghRes.ok) {
    const ghData = await ghRes.json().catch(() => ({}));
    state.githubRepos = ghData.repos || [];
  } else {
    state.githubRepos = [];
  }

  if (spRes && spRes.ok) {
    state.spotify = await spRes.json().catch(() => null);
  } else {
    state.spotify = null;
  }

  renderAuthUI();
  renderProfile();
  renderTop8();
  renderComments();
  syncTop8EditorFromSlot(Number($('#top8-form').elements.slot.value));
  if (canAdmin()) loadAdminUsers();
}

async function loadAdminUsers() {
  if (!canAdmin()) {
    state.adminUsers = [];
    renderAdminUsers();
    return;
  }
  try {
    const res = await fetch('/api/auth?users=1', { headers: adminHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    state.adminUsers = data.users || [];
    state.adminGroups = data.groups || [];
    renderAdminUsers();
  } catch {}
}

async function updateUserAccount(userId, patch) {
  try {
    const res = await fetch('/api/auth', {
      method: 'PATCH',
      headers: adminHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ user_id: userId, ...patch }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not update user');
    showToast('User updated');
    await loadAdminUsers();
  } catch (err) {
    showToast(err.message);
    await loadAdminUsers();
  }
}

async function logoutAccount() {
  await fetch('/api/auth', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'logout' }),
  }).catch(() => {});
  state.me = null;
  state.adminUsers = [];
  showToast('Signed out');
  authDrawer.close();
  await loadAll();
}

async function loadCommentsPage(cursor = state.commentsPage.cursor, limit = state.commentsPage.limit) {
  const qs = new URLSearchParams({
    limit: String(limit || DEFAULT_PAGE_SIZE),
    rid: getReactorId(),
  });
  if (cursor) qs.set('cursor', String(cursor));

  const res = await fetch(`/api/wall?${qs.toString()}`);
  if (!res.ok) throw new Error('Failed to load comments');
  const data = await res.json();
  state.comments = data.comments || [];
  if (data.page) {
    state.commentsPage = data.page;
  }
  editingCommentId = null;
  openReactPickerId = null;
  replyingTo = null;
  renderComments();
}

async function submitReply(parentId, author, body, submitHost) {
  update(submitHost, { disabled: true, label: 'Posting...' });
  try {
    const res = await fetch('/api/wall', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ parent_id: parentId, author, body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not post reply');
    replyingTo = null;
    showToast('Reply posted!');
    await loadCommentsPage(state.commentsPage.cursor);
  } catch (err) {
    showToast(err.message);
  } finally {
    if (submitHost.isConnected) update(submitHost, { disabled: false, label: 'Post Reply' });
  }
}

async function toggleReaction(commentId, emoji) {
  openReactPickerId = null;
  try {
    const res = await fetch('/api/wall', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'react',
        comment_id: commentId,
        emoji,
        reactor_id: getReactorId(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Could not react');
      renderComments();
      return;
    }
    const target = state.comments.find((item) => item.id === commentId);
    if (target && Array.isArray(data.reactions)) {
      target.reactions = data.reactions;
    }
    renderComments();
  } catch (err) {
    showToast(err.message);
  }
}

async function updateComment(id, author, body) {
  const res = await fetch('/api/wall', {
    method: 'PUT',
    headers: adminHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({ id, author, body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showToast(data.error || 'Update failed');
    return;
  }
  editingCommentId = null;
  showToast('Comment updated');
  await loadCommentsPage(state.commentsPage.cursor);
}

async function deleteComment(id) {
  const res = await fetch(`/api/wall?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  });
  if (!res.ok) {
    showToast('Delete failed');
    return;
  }
  if (editingCommentId === id) editingCommentId = null;
  showToast('Comment deleted');
  await loadCommentsPage(state.commentsPage.cursor);
  if (!state.comments.length && state.cursorStack.length) {
    const prev = state.cursorStack.pop() ?? null;
    await loadCommentsPage(prev);
  }
}

async function adminPost(payload) {
  if (!canAdmin()) throw new Error('Sign in as Admin or enter Admin Key first');
  const res = await fetch('/api/admin', {
    method: 'POST',
    headers: adminHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function syncTop8EditorFromSlot(slot) {
  const existing = state.top8.find((x) => x.slot === slot);
  const f = $('#top8-form').elements;
  f.type.value = existing?.type || 'link';
  f.title.value = existing?.title || '';
  f.url.value = existing?.url || '';
  f.image_url.value = existing?.image_url || '';
  f.note.value = existing?.note || '';
}

// --- EVENT LISTENERS ---

$('#admin-key-input').addEventListener('input', (e) => {
  setAdminKey(e.target.value.trim());
  renderAdminStatus();
  renderComments();
  if (canAdmin()) loadAdminUsers();
  else renderAdminUsers();
});

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget.elements;
  update(loginSubmitHost, { disabled: true, label: 'Signing in...' });
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'login',
        identifier: f.identifier.value,
        password: f.password.value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Login failed');
    e.currentTarget.reset();
    showToast(`Signed in as @${data.user.handle}`);
    authDrawer.close();
    await loadAll();
  } catch (err) {
    showToast(err.message);
  } finally {
    update(loginSubmitHost, { disabled: false, label: 'Sign In' });
  }
});

$('#register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget.elements;
  update(registerSubmitHost, { disabled: true, label: 'Creating...' });
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'register',
        handle: f.handle.value,
        email: f.email.value,
        password: f.password.value,
        admin_key: f.admin_key.value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Registration failed');
    e.currentTarget.reset();
    showToast(`Welcome @${data.user.handle} (${data.user.group_name})`);
    authDrawer.close();
    await loadAll();
  } catch (err) {
    showToast(err.message);
  } finally {
    update(registerSubmitHost, { disabled: false, label: 'Create Account' });
  }
});

commentsSwitchHost.addEventListener('vui:switch-change', async (e) => {
  const nextChecked = Boolean(e.detail?.checked);
  try {
    await adminPost({
      action: 'update_settings',
      settings: { comments_enabled: nextChecked ? 'true' : 'false' },
    });
    showToast(nextChecked ? 'Comments turned ON' : 'Comments turned OFF');
    await loadAll();
  } catch (err) {
    update(commentsSwitchHost, { checked: state.settings.comments_enabled === 'true' });
    showToast(err.message);
  }
});

githubAutoSwitchHost.addEventListener('vui:switch-change', async (e) => {
  const nextChecked = Boolean(e.detail?.checked);
  try {
    await adminPost({
      action: 'update_settings',
      settings: { github_auto_top8: nextChecked ? 'true' : 'false' },
    });
    showToast(nextChecked ? 'GitHub Top 8 auto-fill ON' : 'GitHub Top 8 auto-fill OFF');
    await loadAll();
  } catch (err) {
    update(githubAutoSwitchHost, { checked: state.settings.github_auto_top8 !== 'false' });
    showToast(err.message);
  }
});

async function goPrevCommentsPage() {
  if (!state.cursorStack.length) return;
  const prevCursor = state.cursorStack.pop() ?? null;
  try {
    await loadCommentsPage(prevCursor);
  } catch (err) {
    showToast(err.message);
  }
}

async function goNextCommentsPage() {
  const p = state.commentsPage;
  if (!p.has_more || !p.next_cursor) return;
  state.cursorStack.push(p.cursor ?? null);
  try {
    await loadCommentsPage(p.next_cursor);
  } catch (err) {
    state.cursorStack.pop();
    showToast(err.message);
  }
}

$('#comments-page-size').addEventListener('change', async (e) => {
  const nextLimit = Number(e.target.value);
  setPageSize(nextLimit);
  state.cursorStack = [];
  try {
    await loadCommentsPage(null, nextLimit);
  } catch (err) {
    showToast(err.message);
  }
});

$('#comments-prev-btn').addEventListener('click', goPrevCommentsPage);
$('#comments-prev-btn-bottom').addEventListener('click', goPrevCommentsPage);
$('#comments-next-btn').addEventListener('click', goNextCommentsPage);
$('#comments-next-btn-bottom').addEventListener('click', goNextCommentsPage);

$('#comment-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  update(commentSubmitHost, { disabled: true, label: 'Posting...' });
  try {
    const res = await fetch('/api/wall', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        author: form.elements.author.value,
        body: form.elements.body.value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not post comment');
    form.reset();
    renderAuthUI();
    state.cursorStack = [];
    showToast('Comment posted to wall!');
    await loadCommentsPage(null);
  } catch (err) {
    showToast(err.message);
  } finally {
    update(commentSubmitHost, { disabled: false, label: 'Post Comment' });
  }
});

$('#settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget.elements;
  update(saveSettingsHost, { disabled: true, label: 'Saving...' });
  try {
    await adminPost({
      action: 'update_settings',
      settings: {
        display_name: f.display_name.value,
        tagline: f.tagline.value,
        mood: f.mood.value,
        bio: f.bio.value,
        avatar_url: f.avatar_url.value,
        github_username: f.github_username.value,
        song_title: f.song_title.value,
        song_url: f.song_url.value,
        fav_song_title: f.fav_song_title.value,
        fav_song_url: f.fav_song_url.value,
      },
    });
    showToast('Profile settings saved!');
    await loadAll();
  } catch (err) {
    showToast(err.message);
  } finally {
    update(saveSettingsHost, { disabled: false, label: 'Save Profile Settings' });
  }
});

$('#top8-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget.elements;
  update(saveTop8Host, { disabled: true, label: 'Saving...' });
  try {
    await adminPost({
      action: 'upsert_top8',
      slot: Number(f.slot.value),
      type: f.type.value,
      title: f.title.value,
      url: f.url.value,
      image_url: f.image_url.value,
      note: f.note.value,
    });
    showToast(`Saved Top 8 slot #${f.slot.value}!`);
    await loadAll();
  } catch (err) {
    showToast(err.message);
  } finally {
    update(saveTop8Host, { disabled: false, label: 'Save Slot' });
  }
});

$('#top8-form').elements.slot.addEventListener('change', (e) => {
  syncTop8EditorFromSlot(Number(e.target.value));
});

loadAll().catch((err) => {
  $('#bio').textContent = `Error loading profile: ${err.message}`;
  showToast(`Failed to load profile: ${err.message}`);
});

// Event-based live Profile Song refresh via stateless Worker /sync (no timers/polling, no DO quota drain)
let syncInFlight = false;
async function syncSongNow() {
  if (syncInFlight) return;
  syncInFlight = true;
  try {
    const res = await fetch('https://mypersonalspace-discord-sync.ngpiesco.workers.dev/sync');
    if (!res.ok) return;
    const data = await res.json().catch(() => null);
    const next = data?.settings;
    if (!next) return;
    const prev = state.settings;
    if (
      next.song_url !== prev.song_url ||
      next.song_title !== prev.song_title ||
      next.song_source !== prev.song_source ||
      next.fav_song_url !== prev.fav_song_url ||
      next.fav_song_title !== prev.fav_song_title
    ) {
      state.settings = { ...prev, ...next };
      renderSongPlayer();
    }
  } catch {
  } finally {
    syncInFlight = false;
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) syncSongNow();
});
window.addEventListener('focus', syncSongNow);
window.addEventListener('online', syncSongNow);
syncSongNow();
