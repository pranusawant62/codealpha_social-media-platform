import { apiRequest, getToken, setToken } from './api.js';
import {
  el,
  svgIcon,
  formatRelativeTime,
  animateCount,
  renderCaptionWithHashtags,
  openModal,
  closeModal,
  initDialogInfrastructure,
  initAccessibleValidation,
} from './utils.js';
import {
  showToast,
  confirmDialog,
  createAvatar,
  createVerifiedBadge,
  createSkeletonFeed,
  createEmptyState,
} from './ui.js';

function loadViewedStories() {
  try {
    const raw = localStorage.getItem('connectly_viewed_stories');
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function saveViewedStories(set) {
  try {
    localStorage.setItem('connectly_viewed_stories', JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage errors
  }
}

const state = {
  user: null,
  unreadNotifications: 0,
  unreadMessages: 0,
  currentNav: 'home', // home | explore | bookmarks | notifications | messages | profile | settings
  feedScope: 'all', // all | following
  activeHashtag: '',
  exploreTag: '',
  exploreQuery: '',
  profileTargetId: null,
  profileTab: 'grid', // grid | saved | feed | about
  posts: [],
  page: 1,
  hasMore: false,
  loadingFeed: false,
  editPostRemoveImage: false,
  openCommentsFor: new Set(),
  storyGroups: [],
  viewedStories: loadViewedStories(),
  storyTimer: null,
  conversations: [],
  activeConversationId: null,
  activeChatMessages: [],
  pollTimer: null,
};

/* ==========================================================================
   Splash Screen Introduction (~2s once per session)
   ========================================================================== */
let splashTimer = null;
function runSplashIntro({ force = false } = {}) {
  const splash = document.getElementById('splash-screen');
  if (!splash) return;

  if (!force && document.documentElement.dataset.skipSplash === 'true') {
    return;
  }

  clearTimeout(splashTimer);
  delete document.documentElement.dataset.skipSplash;
  splash.classList.remove('is-leaving');

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const duration = reduced ? 650 : 2100;

  const dismiss = () => {
    clearTimeout(splashTimer);
    splash.classList.add('is-leaving');
    try {
      sessionStorage.setItem('connectly_intro_seen', '1');
    } catch {
      // Ignore storage error
    }
    setTimeout(() => {
      document.documentElement.dataset.skipSplash = 'true';
    }, 520);
  };

  splash.addEventListener('click', dismiss, { once: true });
  splashTimer = setTimeout(dismiss, duration);
}

/* ==========================================================================
   Auth Screen / App Shell Switching
   ========================================================================== */
function switchAuthView(viewName) {
  const views = {
    login: document.getElementById('auth-view-login'),
    register: document.getElementById('auth-view-register'),
    forgot: document.getElementById('auth-view-forgot'),
  };
  for (const [key, node] of Object.entries(views)) {
    if (node) node.classList.toggle('hidden', key !== viewName);
  }
  document.getElementById('page-login-error')?.classList.add('hidden');
  document.getElementById('page-reg-error')?.classList.add('hidden');
  document.getElementById('page-forgot-feedback')?.classList.add('hidden');
}

function showAuthScreen(viewName = 'login') {
  document.documentElement.dataset.authInitial = 'auth';
  document.getElementById('app-shell-root').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');
  switchAuthView(viewName);
}

function showAppShell() {
  document.documentElement.dataset.authInitial = 'app';
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-shell-root').classList.remove('hidden');
}

/* ==========================================================================
   Theme Management (System / Light / Dark)
   ========================================================================== */
function getThemePreference() {
  try {
    const val = localStorage.getItem('color-scheme');
    return val === 'light' || val === 'dark' ? val : 'system';
  } catch {
    return 'system';
  }
}

function getEffectiveTheme() {
  const pref = getThemePreference();
  if (pref === 'light' || pref === 'dark') return pref;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyThemePreference(choice) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  try {
    if (choice === 'light' || choice === 'dark') localStorage.setItem('color-scheme', choice);
    else localStorage.removeItem('color-scheme');
  } catch {
    // Ignore storage restriction
  }

  if (choice === 'light' || choice === 'dark') {
    meta.content = choice;
    document.documentElement.dataset.theme = choice;
  } else {
    meta.content = 'light dark';
    delete document.documentElement.dataset.theme;
  }

  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.themeChoice === choice);
  });
}

function toggleQuickTheme() {
  const currentEffective = getEffectiveTheme();
  const target = currentEffective === 'dark' ? 'light' : 'dark';
  const systemScheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  applyThemePreference(target === systemScheme ? 'system' : target);
  showToast(`Switched to ${target} mode`, 'info');
}

/* ==========================================================================
   Scroll Reveal Fallback
   ========================================================================== */
let revealObserver = null;
function observeRevealCard(card) {
  if (
    CSS.supports('(animation-timeline: view()) and (animation-range: entry)') ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  if (!revealObserver) {
    revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.remove('reveal-pending');
            entry.target.classList.add('reveal-visible');
            revealObserver.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08 }
    );
  }
  card.classList.add('reveal-pending');
  revealObserver.observe(card);
}

/* ==========================================================================
   Auth Chrome & Logout
   ========================================================================== */
function requireSignedIn(actionName = 'continue') {
  if (state.user) return true;
  showToast(`Log in or sign up to ${actionName}.`, 'info');
  showAuthScreen('login');
  return false;
}

function updateUserChrome() {
  const box = document.getElementById('sidebar-account-box');
  box.textContent = '';

  const composerAvatar = document.getElementById('composer-avatar-slot');
  composerAvatar.textContent = '';

  const rightSummary = document.getElementById('right-user-summary');
  rightSummary.textContent = '';

  if (state.user) {
    composerAvatar.appendChild(createAvatar(state.user, 'avatar-md'));
    box.appendChild(
      el(
        'div',
        { className: 'account-mini-card' },
        createAvatar(state.user, 'avatar-sm'),
        el(
          'div',
          { className: 'account-mini-info' },
          el('div', { className: 'account-mini-name' }, state.user.fullName),
          el('div', { className: 'account-mini-handle' }, `@${state.user.username}`)
        ),
        el(
          'button',
          { type: 'button', className: 'text-link-btn', onClick: handleLogout },
          'Log out'
        )
      )
    );

    rightSummary.appendChild(
      el(
        'div',
        { className: 'account-mini-card' },
        createAvatar(state.user, 'avatar-md'),
        el(
          'div',
          { className: 'account-mini-info' },
          el('div', { className: 'account-mini-name' }, state.user.fullName),
          el('div', { className: 'account-mini-handle' }, `@${state.user.username}`)
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-soft btn-sm',
            onClick: () => navigateTo('profile', { userId: state.user.id }),
          },
          'Profile'
        )
      )
    );
  }

  updateNotificationBadges();
  updateMessageBadges();
  renderSettingsPrivacyCard();
  renderSettingsAccountCard();
}

function updateNotificationBadges() {
  document.querySelectorAll('[data-notif-badge]').forEach((badge) => {
    if (state.user && state.unreadNotifications > 0) {
      badge.textContent = state.unreadNotifications > 99 ? '99+' : String(state.unreadNotifications);
      badge.classList.remove('hidden');
    } else {
      badge.textContent = '0';
      badge.classList.add('hidden');
    }
  });
}

function updateMessageBadges() {
  document.querySelectorAll('[data-msg-badge]').forEach((badge) => {
    if (state.user && state.unreadMessages > 0) {
      badge.textContent = state.unreadMessages > 99 ? '99+' : String(state.unreadMessages);
      badge.classList.remove('hidden');
    } else {
      badge.textContent = '0';
      badge.classList.add('hidden');
    }
  });
}

async function handleLogout() {
  const ok = await confirmDialog({
    title: 'Log out of Connectly?',
    message: 'You can sign back in anytime with your email or username.',
    confirmText: 'Log Out',
    danger: false,
  });
  if (!ok) return;

  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } catch {
    // Proceed clearing client session
  }
  clearInterval(state.pollTimer);
  state.pollTimer = null;
  setToken('');
  state.user = null;
  state.unreadNotifications = 0;
  state.unreadMessages = 0;
  state.conversations = [];
  state.activeConversationId = null;
  state.activeChatMessages = [];
  state.posts = [];
  showAuthScreen('login');
  showToast('Logged out successfully.', 'info');
}

/* ==========================================================================
   Navigation & View Switching
   ========================================================================== */
function setActiveNavButtons(navKey) {
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    const active = btn.dataset.nav === navKey;
    btn.classList.toggle('is-active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
}

function showViewPanel(panelId) {
  document.querySelectorAll('.view-panel').forEach((panel) => {
    const isTarget = panel.id === panelId;
    panel.classList.toggle('hidden', !isTarget);
    panel.classList.toggle('is-active', isTarget);
  });
}

async function navigateTo(navKey, options = {}) {
  state.currentNav = navKey;
  setActiveNavButtons(navKey);

  const titleMap = {
    home: 'Home Feed',
    explore: 'Explore',
    bookmarks: 'Saved Bookmarks',
    notifications: 'Notifications',
    messages: 'Messages',
    profile: 'Profile',
    settings: 'More & Settings',
  };

  if (navKey === 'home' || navKey === 'bookmarks') {
    if (navKey === 'bookmarks' && !requireSignedIn('view your saved bookmarks')) return;
    document.getElementById('view-title').textContent = titleMap[navKey];
    showViewPanel('view-feed');
    document.querySelector('.stories-card').classList.toggle('hidden', navKey !== 'home');
    document.querySelector('.composer-card').classList.toggle('hidden', navKey === 'bookmarks');
    document.getElementById('feed-controls-row').classList.toggle('hidden', navKey === 'bookmarks');
    if (options.hashtag !== undefined) state.activeHashtag = options.hashtag;
    await loadPosts({ reset: true });
    return;
  }

  if (navKey === 'explore') {
    document.getElementById('view-title').textContent = titleMap.explore;
    showViewPanel('view-explore');
    await loadExploreView();
    return;
  }

  if (navKey === 'notifications') {
    if (!requireSignedIn('view notifications')) return;
    document.getElementById('view-title').textContent = titleMap.notifications;
    showViewPanel('view-notifications');
    await loadNotificationsPage();
    return;
  }

  if (navKey === 'messages') {
    if (!requireSignedIn('view your messages')) return;
    document.getElementById('view-title').textContent = titleMap.messages;
    showViewPanel('view-messages');
    await loadMessagesView();
    return;
  }

  if (navKey === 'profile') {
    const targetId = options.userId || state.user?.id;
    if (!targetId) {
      requireSignedIn('view your profile');
      return;
    }
    state.profileTargetId = targetId;
    if (state.user && targetId !== state.user.id && state.profileTab === 'saved') {
      state.profileTab = 'grid';
    }
    document.getElementById('view-title').textContent =
      state.user && targetId === state.user.id ? 'My Profile' : 'Creator Profile';
    showViewPanel('view-profile');
    await loadProfileView(targetId);
    return;
  }

  if (navKey === 'settings') {
    document.getElementById('view-title').textContent = titleMap.settings;
    showViewPanel('view-settings');
    applyThemePreference(getThemePreference());
    renderSettingsPrivacyCard();
    renderSettingsAccountCard();
  }
}

function refreshCurrentView() {
  if (state.currentNav === 'profile' && state.profileTargetId) {
    loadProfileView(state.profileTargetId);
  } else if (state.currentNav === 'explore') {
    loadExploreView();
  } else if (state.currentNav === 'notifications') {
    loadNotificationsPage();
  } else if (state.currentNav === 'messages') {
    loadMessagesView();
  } else if (state.currentNav === 'home' || state.currentNav === 'bookmarks') {
    loadPosts({ reset: true });
    loadStories();
  }
  loadRightSidebar();
}

/* ==========================================================================
   Explore Page (Responsive Grid + Search + Categories)
   ========================================================================== */
async function loadExploreView() {
  const grid = document.getElementById('explore-grid');
  const catsEl = document.getElementById('explore-categories');
  grid.textContent = '';
  grid.appendChild(createSkeletonFeed(2));

  try {
    const [tagsRes, postsRes] = await Promise.all([
      apiRequest('/api/posts/trending-hashtags'),
      apiRequest(
        `/api/posts?filter=explore&limit=18${
          state.exploreTag ? `&hashtag=${encodeURIComponent(state.exploreTag)}` : ''
        }${state.exploreQuery ? `&q=${encodeURIComponent(state.exploreQuery)}` : ''}`
      ),
    ]);

    catsEl.textContent = '';
    const allPill = el(
      'button',
      {
        type: 'button',
        className: `explore-cat-pill ${!state.exploreTag ? 'is-active' : ''}`,
        onClick: () => {
          state.exploreTag = '';
          loadExploreView();
        },
      },
      'All'
    );
    catsEl.appendChild(allPill);

    for (const t of tagsRes.hashtags || []) {
      catsEl.appendChild(
        el(
          'button',
          {
            type: 'button',
            className: `explore-cat-pill ${state.exploreTag === t.tag ? 'is-active' : ''}`,
            onClick: () => {
              state.exploreTag = t.tag;
              loadExploreView();
            },
          },
          `#${t.tag}`
        )
      );
    }

    grid.textContent = '';
    const posts = postsRes.posts || [];
    if (posts.length === 0) {
      grid.appendChild(
        el(
          'div',
          { style: 'grid-column:1 / -1;' },
          createEmptyState({
            title: 'Nothing matching in Explore',
            description: 'Try another search keyword or switch back to All topics.',
            ctaText: 'Reset Explore',
            onCta: () => {
              state.exploreTag = '';
              state.exploreQuery = '';
              document.getElementById('explore-search-input').value = '';
              loadExploreView();
            },
          })
        )
      );
      return;
    }

    posts.forEach((p, idx) => {
      const contentNode = p.image
        ? el('img', { src: p.image, alt: p.caption || 'Explore post', loading: 'lazy' })
        : el('div', { className: 'grid-tile-text' }, el('p', {}, p.caption || 'Editorial note'));

      const overlay = el(
        'div',
        { className: 'grid-tile-overlay' },
        el(
          'span',
          { className: 'grid-tile-stat' },
          svgIcon([{ tag: 'path', attrs: { d: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z' } }]),
          String(p.likesCount || 0)
        ),
        el(
          'span',
          { className: 'grid-tile-stat' },
          svgIcon([{ tag: 'path', attrs: { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' } }]),
          String(p.commentsCount || 0)
        )
      );

      grid.appendChild(
        el(
          'button',
          {
            type: 'button',
            className: `grid-tile explore-tile ${idx % 7 === 0 && p.image ? 'is-featured' : ''}`,
            'aria-label': `View post by ${p.author?.fullName || 'creator'}`,
            onClick: () => openPostDetailModal(p.id),
          },
          contentNode,
          overlay
        )
      );
    });
  } catch (err) {
    grid.textContent = '';
    grid.appendChild(
      el(
        'div',
        { style: 'grid-column:1 / -1;' },
        createEmptyState({
          title: 'Unable to load Explore',
          description: err.message,
          ctaText: 'Retry',
          onCta: loadExploreView,
        })
      )
    );
  }
}

/* ==========================================================================
   Instagram-Style Stories Strip & Auto-Advancing Viewer
   ========================================================================== */
async function loadStories() {
  try {
    const data = await apiRequest('/api/stories');
    state.storyGroups = data.storyGroups || [];
    renderStories(state.storyGroups);
  } catch {
    renderStories([]);
  }
}

function openCreateStoryModal() {
  if (!requireSignedIn('share a story')) return;
  document.getElementById('create-story-error').classList.add('hidden');
  document.getElementById('create-story-form').reset();
  document.getElementById('story-image-preview').src = '';
  document.getElementById('story-image-preview-box').classList.add('hidden');
  openModal(document.getElementById('create-story-dialog'));
}

function renderStories(groups = []) {
  const track = document.getElementById('stories-track');
  track.textContent = '';

  const addStoryBtn = el(
    'button',
    {
      type: 'button',
      className: 'story-item',
      onClick: openCreateStoryModal,
    },
    el(
      'span',
      { className: 'story-ring story-add-ring' },
      createAvatar(state.user || { fullName: 'You' }, 'avatar-md'),
      el(
        'span',
        { className: 'story-add-badge', 'aria-hidden': 'true' },
        svgIcon([
          { tag: 'path', attrs: { d: 'M12 5v14' } },
          { tag: 'path', attrs: { d: 'M5 12h14' } },
        ])
      )
    ),
    el('span', { className: 'story-name' }, 'Add Story')
  );
  track.appendChild(addStoryBtn);

  groups.forEach((group, groupIdx) => {
    const isViewed = !group.hasUnviewed || state.viewedStories.has(group.user.id);
    const item = el(
      'button',
      {
        type: 'button',
        className: `story-item ${isViewed ? 'is-viewed' : ''}`,
        dataset: { storyUserId: group.user.id },
        onClick: () => openStoryModal(groupIdx, 0),
      },
      el('span', { className: 'story-ring' }, createAvatar(group.user, 'avatar-md')),
      el('span', { className: 'story-name' }, group.user.fullName.split(' ')[0])
    );
    track.appendChild(item);
  });
}

function stopStoryTimer() {
  clearTimeout(state.storyTimer);
  state.storyTimer = null;
}

function openStoryModal(groupIdx, itemIdx = 0) {
  const group = state.storyGroups[groupIdx];
  const story = group?.stories?.[itemIdx];
  if (!group || !story) return;
  stopStoryTimer();

  if (state.user && !story.isViewed) {
    story.isViewed = true;
    apiRequest(`/api/stories/${story.id}/view`, { method: 'POST' })
      .then((res) => {
        if (res && typeof res.viewsCount === 'number') story.viewsCount = res.viewsCount;
      })
      .catch(() => {});
  }

  const allSeenInGroup = group.stories.every((s) => s.isViewed);
  if (allSeenInGroup) {
    group.hasUnviewed = false;
    state.viewedStories.add(group.user.id);
    saveViewedStories(state.viewedStories);
    document.querySelectorAll(`[data-story-user-id="${group.user.id}"]`).forEach((node) => {
      node.classList.add('is-viewed');
    });
  }

  const dialog = document.getElementById('story-dialog');
  const body = document.getElementById('story-viewer-body');
  body.textContent = '';

  const barsRow = el('div', {
    className: 'story-bars-row',
    style: `grid-template-columns: repeat(${group.stories.length}, 1fr);`,
  });
  group.stories.forEach((_, idx) => {
    const cls = idx < itemIdx ? 'is-done' : idx === itemIdx ? 'is-active' : '';
    barsRow.appendChild(el('div', { className: `story-bar-track ${cls}` }, el('div', { className: 'story-bar-fill' })));
  });

  const closeBtn = el(
    'button',
    {
      type: 'button',
      className: 'icon-btn icon-btn-sm',
      style: 'background:rgba(248,246,242,0.14); border-color:rgba(248,246,242,0.25); color:#F8F6F2;',
      'aria-label': 'Close story viewer',
      onClick: () => {
        stopStoryTimer();
        closeModal(dialog);
      },
    },
    svgIcon([
      { tag: 'path', attrs: { d: 'M18 6 6 18' } },
      { tag: 'path', attrs: { d: 'm6 6 12 12' } },
    ])
  );

  const headerActions = el('div', { className: 'story-header-actions' });
  if (story.isMine) {
    headerActions.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-danger btn-sm',
          onClick: async () => {
            stopStoryTimer();
            const ok = await confirmDialog({
              title: 'Delete Story?',
              message: 'Remove this story permanently before its 24-hour expiration?',
              confirmText: 'Delete Story',
            });
            if (!ok) {
              openStoryModal(groupIdx, itemIdx);
              return;
            }
            try {
              await apiRequest(`/api/stories/${story.id}`, { method: 'DELETE' });
              await closeModal(dialog);
              showToast('Story deleted.', 'info');
              await loadStories();
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        'Delete'
      )
    );
  }
  headerActions.appendChild(closeBtn);

  const header = el(
    'div',
    { className: 'story-viewer-header' },
    el(
      'div',
      { style: 'display:flex; align-items:center; gap:10px;' },
      createAvatar(group.user, 'avatar-sm'),
      el(
        'div',
        {},
        el('h1', { id: 'story-author-name', style: 'font-size:0.95rem; color:#F8F6F2; padding:0;' }, group.user.fullName),
        el(
          'div',
          { style: 'font-size:0.75rem; color:rgba(248,246,242,0.75);' },
          `@${group.user.username} · ${formatRelativeTime(story.createdAt)}${story.isMine ? ` · ${story.viewsCount} views` : ''}`
        )
      )
    ),
    headerActions
  );

  const stage = el(
    'div',
    { className: 'story-media-stage' },
    el('img', {
      className: 'story-media-img',
      src: story.image,
      alt: `${group.user.fullName}'s story`,
    }),
    story.textOverlay ? el('div', { className: 'story-overlay-caption' }, story.textOverlay) : null
  );

  const goNext = () => {
    if (itemIdx + 1 < group.stories.length) {
      openStoryModal(groupIdx, itemIdx + 1);
    } else if (groupIdx + 1 < state.storyGroups.length) {
      openStoryModal(groupIdx + 1, 0);
    } else {
      stopStoryTimer();
      closeModal(dialog);
    }
  };

  const goPrev = () => {
    if (itemIdx > 0) {
      openStoryModal(groupIdx, itemIdx - 1);
    } else if (groupIdx > 0) {
      const prevGroup = state.storyGroups[groupIdx - 1];
      openStoryModal(groupIdx - 1, Math.max(0, prevGroup.stories.length - 1));
    } else {
      openStoryModal(0, 0);
    }
  };

  const hasNext = itemIdx + 1 < group.stories.length || groupIdx + 1 < state.storyGroups.length;

  const controls = el(
    'div',
    { className: 'story-viewer-controls' },
    el(
      'button',
      {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        style: 'color:#F8F6F2; border-color:rgba(248,246,242,0.28);',
        onClick: goPrev,
      },
      'Previous'
    ),
    el(
      'button',
      {
        type: 'button',
        className: 'btn btn-soft btn-sm',
        onClick: async () => {
          stopStoryTimer();
          await closeModal(dialog);
          openProfileQuickView(group.user.id);
        },
      },
      'View Profile'
    ),
    el(
      'button',
      {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        onClick: goNext,
      },
      hasNext ? 'Next' : 'Finish'
    )
  );

  body.append(el('div', {}, barsRow, header), stage, controls);
  openModal(dialog);

  state.storyTimer = setTimeout(() => {
    if (!dialog.open) return;
    goNext();
  }, 5000);
}

/* ==========================================================================
   Image Viewer Lightbox & Report Dialog
   ========================================================================== */
function openImageViewer(src, caption = '') {
  if (!src) return;
  document.getElementById('image-viewer-img').src = src;
  document.getElementById('image-viewer-caption').textContent = caption;
  openModal(document.getElementById('image-viewer-dialog'));
}

function openReportDialog(targetId, targetType = 'post') {
  if (!requireSignedIn('submit a report')) return;
  document.getElementById('report-target-type').value = targetType;
  document.getElementById('report-post-id').value = targetId;
  document.getElementById('report-dialog-title').textContent = targetType === 'user' ? 'Report Account' : 'Report Post';
  document.getElementById('report-dialog-subtitle').textContent =
    targetType === 'user'
      ? 'Help keep Connectly safe. Why are you reporting this account?'
      : 'Help keep Connectly safe and authentic. Why are you reporting this post?';
  openModal(document.getElementById('report-dialog'));
}

/* ==========================================================================
   Feed Loading, Post Cards, Double-Click Heart Burst & Three-Dot Menu
   ========================================================================== */
function updateFilterBanner() {
  const pill = document.getElementById('active-filter-pill');
  const label = document.getElementById('active-filter-label');
  if (state.activeHashtag) {
    label.textContent = `#${state.activeHashtag}`;
    pill.classList.remove('hidden');
  } else {
    pill.classList.add('hidden');
  }
}

async function loadPosts({ reset = false } = {}) {
  if (state.loadingFeed) return;
  state.loadingFeed = true;

  const feedList = document.getElementById('feed-list');
  const loadMoreBtn = document.getElementById('load-more-btn');
  feedList.setAttribute('aria-busy', 'true');

  if (reset) {
    state.page = 1;
    state.posts = [];
    feedList.textContent = '';
    feedList.appendChild(createSkeletonFeed(3));
  }

  updateFilterBanner();

  try {
    const params = new URLSearchParams({
      page: String(state.page),
      limit: '6',
    });

    if (state.currentNav === 'bookmarks') params.set('filter', 'bookmarks');
    else params.set('filter', state.feedScope);

    if (state.activeHashtag) params.set('hashtag', state.activeHashtag);

    const data = await apiRequest(`/api/posts?${params.toString()}`);

    if (reset) feedList.textContent = '';

    state.hasMore = Boolean(data.pagination?.hasMore);
    const incoming = data.posts || [];
    state.posts = reset ? incoming : [...state.posts, ...incoming];

    if (state.posts.length === 0) {
      const emptyCfg =
        state.currentNav === 'bookmarks'
          ? {
              title: 'No saved posts yet',
              description: 'Bookmark inspiring posts in your feed so you can revisit them anytime.',
              ctaText: 'Back to Home',
              onCta: () => navigateTo('home'),
            }
          : state.activeHashtag
          ? {
              title: `No posts tagged #${state.activeHashtag}`,
              description: 'Clear the hashtag filter or publish the first post with this tag!',
              ctaText: 'Clear Filter',
              onCta: () => {
                state.activeHashtag = '';
                loadPosts({ reset: true });
              },
            }
          : {
              title: 'Your feed is quiet',
              description: 'Follow more creators or share your first post with the Connectly community.',
              ctaText: 'Create First Post',
              onCta: () => openPostModal(),
            };
      feedList.appendChild(createEmptyState(emptyCfg));
    } else {
      for (const post of incoming) {
        const card = buildPostCard(post);
        feedList.appendChild(card);
        observeRevealCard(card);
      }
    }

    loadMoreBtn.classList.toggle('hidden', !state.hasMore);
  } catch (err) {
    if (reset) feedList.textContent = '';
    feedList.appendChild(
      createEmptyState({
        title: 'Unable to load feed',
        description: err.message || 'Please check your connection and try again.',
        ctaText: 'Retry',
        onCta: () => loadPosts({ reset: true }),
      })
    );
  } finally {
    state.loadingFeed = false;
    feedList.setAttribute('aria-busy', 'false');
  }
}

function openPostOptionsPopover(post, triggerBtn, cardEl, bookmarkBtn) {
  const pop = document.getElementById('post-options-popover');
  const list = document.getElementById('post-options-list');
  list.textContent = '';

  const isOwnPost = Boolean(state.user && post.author?.id === state.user.id);
  const closePop = () => {
    if (pop.matches(':popover-open')) pop.hidePopover();
  };

  if (isOwnPost) {
    list.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: 'menu-action-item',
          onClick: () => {
            closePop();
            openPostModal(post);
          },
        },
        svgIcon([{ tag: 'path', attrs: { d: 'M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z' } }]),
        'Edit post'
      )
    );
  }

  if (post.image) {
    list.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: 'menu-action-item',
          onClick: () => {
            closePop();
            openImageViewer(post.image, post.caption || '');
          },
        },
        svgIcon([
          { tag: 'path', attrs: { d: 'M15 3h6v6' } },
          { tag: 'path', attrs: { d: 'm21 3-7 7' } },
          { tag: 'path', attrs: { d: 'M9 21H3v-6' } },
          { tag: 'path', attrs: { d: 'm3 21 7-7' } },
        ]),
        'View full image'
      )
    );
  }

  list.appendChild(
    el(
      'button',
      {
        type: 'button',
        className: 'menu-action-item',
        onClick: async () => {
          closePop();
          const url = `${window.location.origin}/#post-${post.id}`;
          try {
            await navigator.clipboard.writeText(url);
            showToast('Post link copied to clipboard.', 'success');
          } catch {
            showToast('Link: ' + url, 'info');
          }
        },
      },
      svgIcon([
        { tag: 'path', attrs: { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' } },
        { tag: 'path', attrs: { d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' } },
      ]),
      'Copy post link'
    )
  );

  list.appendChild(
    el(
      'button',
      {
        type: 'button',
        className: 'menu-action-item',
        onClick: () => {
          closePop();
          handleToggleBookmark(post.id, bookmarkBtn);
        },
      },
      svgIcon([{ tag: 'path', attrs: { d: 'm19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z' } }]),
      post.isBookmarked ? 'Remove from Bookmarks' : 'Save to Bookmarks'
    )
  );

  if (isOwnPost) {
    list.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: 'menu-action-item is-danger',
          onClick: () => {
            closePop();
            handleDeletePost(post.id, cardEl);
          },
        },
        svgIcon([
          { tag: 'path', attrs: { d: 'M3 6h18' } },
          { tag: 'path', attrs: { d: 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6' } },
          { tag: 'path', attrs: { d: 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2' } },
        ]),
        'Delete post'
      )
    );
  } else {
    list.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: 'menu-action-item is-danger',
          onClick: () => {
            closePop();
            openReportDialog(post.id);
          },
        },
        svgIcon([
          { tag: 'path', attrs: { d: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z' } },
          { tag: 'line', attrs: { x1: '4', x2: '4', y1: '22', y2: '15' } },
        ]),
        'Report post'
      )
    );
  }

  const rect = triggerBtn.getBoundingClientRect();
  pop.style.position = 'fixed';
  pop.style.margin = '0';
  pop.style.top = `${Math.min(window.innerHeight - 230, rect.bottom + 6)}px`;
  pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 224, rect.right - 210))}px`;
  pop.showPopover();
}

function buildPostCard(post, { forceCommentsOpen = false } = {}) {
  const isOwnPost = Boolean(state.user && post.author?.id === state.user.id);

  const followBtn = !isOwnPost && post.author
    ? el(
        'button',
        {
          type: 'button',
          className: `btn-follow ${post.author.isFollowing ? 'is-following' : ''}`,
          dataset: { followUserId: post.author.id },
          onClick: () => handleToggleFollow(post.author.id),
        },
        post.author.isFollowing ? 'Following' : 'Follow'
      )
    : null;

  const captionEl = el('p', { className: 'post-caption' });
  renderCaptionWithHashtags(captionEl, post.caption, (tag) => {
    state.activeHashtag = tag;
    if (state.currentNav !== 'home') navigateTo('home', { hashtag: tag });
    else loadPosts({ reset: true });
  });

  const likeCountSpan = el('span', {}, String(post.likesCount || 0));
  const likeBtn = el(
    'button',
    {
      type: 'button',
      className: `action-pill-btn like-btn ${post.isLiked ? 'is-liked' : ''}`,
      ariaPressed: String(Boolean(post.isLiked)),
      onClick: () => handleToggleLike(post.id, likeBtn, likeCountSpan),
    },
    svgIcon([{ tag: 'path', attrs: { d: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z' } }]),
    likeCountSpan
  );

  const commentCountSpan = el('span', {}, String(post.commentsCount || 0));
  const commentsBox = el('div', {
    className: `post-comments-box ${forceCommentsOpen || state.openCommentsFor.has(post.id) ? '' : 'hidden'}`,
  });

  const commentBtn = el(
    'button',
    {
      type: 'button',
      className: 'action-pill-btn',
      onClick: () => toggleCommentsDrawer(post.id, commentsBox, commentCountSpan),
    },
    svgIcon([{ tag: 'path', attrs: { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' } }]),
    commentCountSpan
  );

  const shareBtn = el(
    'button',
    {
      type: 'button',
      className: 'action-pill-btn',
      onClick: () => handleSharePost(post),
    },
    svgIcon([
      { tag: 'circle', attrs: { cx: '18', cy: '5', r: '3' } },
      { tag: 'circle', attrs: { cx: '6', cy: '12', r: '3' } },
      { tag: 'circle', attrs: { cx: '18', cy: '19', r: '3' } },
      { tag: 'line', attrs: { x1: '8.59', x2: '15.42', y1: '13.51', y2: '17.49' } },
      { tag: 'line', attrs: { x1: '15.41', x2: '8.59', y1: '6.51', y2: '10.49' } },
    ]),
    el('span', {}, 'Share')
  );

  const bookmarkBtn = el(
    'button',
    {
      type: 'button',
      className: `action-pill-btn bookmark-btn ${post.isBookmarked ? 'is-bookmarked' : ''}`,
      'aria-label': post.isBookmarked ? 'Remove bookmark' : 'Save bookmark',
      onClick: () => handleToggleBookmark(post.id, bookmarkBtn),
    },
    svgIcon([{ tag: 'path', attrs: { d: 'm19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z' } }])
  );

  const moreBtn = el(
    'button',
    {
      type: 'button',
      className: 'post-more-btn',
      'aria-label': 'More post options',
      onClick: (e) => openPostOptionsPopover(post, e.currentTarget, card, bookmarkBtn),
    },
    svgIcon([
      { tag: 'circle', attrs: { cx: '12', cy: '12', r: '1' } },
      { tag: 'circle', attrs: { cx: '19', cy: '12', r: '1' } },
      { tag: 'circle', attrs: { cx: '5', cy: '12', r: '1' } },
    ])
  );

  let mediaWrap = null;
  if (post.image) {
    const burstOverlay = el(
      'div',
      { className: 'heart-burst-overlay', 'aria-hidden': 'true' },
      svgIcon([{ tag: 'path', attrs: { d: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z' } }])
    );

    const triggerHeartBurst = async () => {
      burstOverlay.classList.remove('is-bursting');
      void burstOverlay.offsetWidth;
      burstOverlay.classList.add('is-bursting');
      const currentPost = state.posts.find((p) => p.id === post.id) || post;
      if (!currentPost.isLiked) {
        await handleToggleLike(post.id, likeBtn, likeCountSpan);
      }
    };

    const zoomBtn = el(
      'button',
      {
        type: 'button',
        className: 'post-zoom-hint',
        'aria-label': 'View full image',
        onClick: (e) => {
          e.stopPropagation();
          openImageViewer(post.image, post.caption || '');
        },
      },
      svgIcon([
        { tag: 'path', attrs: { d: 'M15 3h6v6' } },
        { tag: 'path', attrs: { d: 'm21 3-7 7' } },
        { tag: 'path', attrs: { d: 'M9 21H3v-6' } },
        { tag: 'path', attrs: { d: 'm3 21 7-7' } },
      ])
    );

    mediaWrap = el(
      'div',
      { className: 'post-media-wrap', onDblclick: triggerHeartBurst },
      el('img', {
        src: post.image,
        alt: post.caption ? `Post visual by ${post.author?.fullName}` : 'Post image',
        className: 'post-media-img',
        loading: 'lazy',
      }),
      zoomBtn,
      burstOverlay
    );
  }

  const viewCommentsLink =
    !forceCommentsOpen && post.commentsCount > 0
      ? el(
          'button',
          {
            type: 'button',
            className: 'post-view-comments-link',
            onClick: () => toggleCommentsDrawer(post.id, commentsBox, commentCountSpan),
          },
          `View all ${post.commentsCount} comment${post.commentsCount === 1 ? '' : 's'}`
        )
      : null;

  const sublineChildren = [
    el('span', {}, `@${post.author?.username || 'user'}`),
    ...(post.location ? [el('span', { 'aria-hidden': 'true' }, '·'), el('span', {}, post.location)] : []),
    el('span', { 'aria-hidden': 'true' }, '·'),
    el('time', { datetime: post.createdAt }, formatRelativeTime(post.createdAt)),
  ];

  const card = el(
    'article',
    { className: 'card post-card', dataset: { postId: post.id } },
    el(
      'header',
      { className: 'post-header' },
      el(
        'button',
        {
          type: 'button',
          className: 'post-author-trigger',
          onClick: () => openProfileQuickView(post.author.id),
        },
        createAvatar(post.author, 'avatar-md'),
        el(
          'div',
          { className: 'post-author-meta' },
          el(
            'div',
            { className: 'post-author-name-row' },
            el('span', { className: 'post-author-name' }, post.author?.fullName || 'Creator'),
            post.author?.verified ? createVerifiedBadge() : null,
            post.author?.roleBadge ? el('span', { className: 'role-chip' }, post.author.roleBadge) : null
          ),
          el('div', { className: 'post-subline' }, ...sublineChildren)
        )
      ),
      el('div', { className: 'post-header-actions' }, followBtn, moreBtn)
    ),
    mediaWrap,
    el('div', { className: 'post-actions-bar' }, likeBtn, commentBtn, shareBtn, bookmarkBtn),
    post.caption ? captionEl : null,
    viewCommentsLink,
    commentsBox
  );

  if (forceCommentsOpen || state.openCommentsFor.has(post.id)) {
    loadAndRenderComments(post.id, commentsBox, commentCountSpan);
  }

  return card;
}

async function handleToggleLike(postId, btn, countSpan) {
  if (!requireSignedIn('like posts')) return;
  try {
    const res = await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
    btn.classList.toggle('is-liked', res.isLiked);
    btn.setAttribute('aria-pressed', String(res.isLiked));
    if (res.isLiked) {
      btn.classList.remove('heart-pop');
      void btn.offsetWidth;
      btn.classList.add('heart-pop');
    }
    animateCount(countSpan, res.likesCount);
    const localPost = state.posts.find((p) => p.id === postId);
    if (localPost) {
      localPost.isLiked = res.isLiked;
      localPost.likesCount = res.likesCount;
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleToggleBookmark(postId, btn) {
  if (!requireSignedIn('bookmark posts')) return;
  try {
    const res = await apiRequest(`/api/posts/${postId}/bookmark`, { method: 'POST' });
    btn?.classList.toggle('is-bookmarked', res.isBookmarked);
    btn?.setAttribute('aria-label', res.isBookmarked ? 'Remove bookmark' : 'Save bookmark');
    if (res.isBookmarked && btn) {
      btn.classList.remove('bookmark-pop');
      void btn.offsetWidth;
      btn.classList.add('bookmark-pop');
    }
    const localPost = state.posts.find((p) => p.id === postId);
    if (localPost) localPost.isBookmarked = res.isBookmarked;
    showToast(res.isBookmarked ? 'Saved to your Bookmarks.' : 'Removed from Bookmarks.', 'success');
    if (state.currentNav === 'bookmarks' && !res.isBookmarked) {
      loadPosts({ reset: true });
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleSharePost(post) {
  const shareUrl = `${window.location.origin}/#post-${post.id}`;
  const shareData = {
    title: `${post.author?.fullName || 'Connectly'} on Connectly`,
    text: post.caption || 'Check out this post on Connectly!',
    url: shareUrl,
  };

  if (navigator.share) {
    try {
      await navigator.share(shareData);
      showToast('Post shared!', 'success');
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }

  try {
    await navigator.clipboard.writeText(shareUrl);
    showToast('Post link copied to clipboard!', 'success');
  } catch {
    showToast('Ready to share link: ' + shareUrl, 'info');
  }
}

async function handleDeletePost(postId, cardEl) {
  const confirmed = await confirmDialog({
    title: 'Delete this post?',
    message: 'This permanently removes the post and its comments from Connectly.',
    confirmText: 'Delete Post',
    danger: true,
  });
  if (!confirmed) return;

  try {
    await apiRequest(`/api/posts/${postId}`, { method: 'DELETE' });
    state.posts = state.posts.filter((p) => p.id !== postId);
    cardEl?.remove();
    showToast('Post deleted.', 'success');
    loadRightSidebar();
    if (state.currentNav === 'profile' && state.profileTargetId) {
      loadProfileView(state.profileTargetId);
    } else if (state.posts.length === 0) {
      loadPosts({ reset: true });
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/* ==========================================================================
   Comments Drawer
   ========================================================================== */
async function toggleCommentsDrawer(postId, box, countSpan) {
  const isHidden = box.classList.contains('hidden');
  if (!isHidden) {
    box.classList.add('hidden');
    state.openCommentsFor.delete(postId);
    return;
  }
  state.openCommentsFor.add(postId);
  box.classList.remove('hidden');
  await loadAndRenderComments(postId, box, countSpan);
}

async function loadAndRenderComments(postId, box, countSpan) {
  box.textContent = '';
  box.appendChild(el('p', { className: 'muted-text', style: 'font-size:0.84rem;' }, 'Loading comments…'));

  try {
    const data = await apiRequest(`/api/posts/${postId}/comments`);
    box.textContent = '';

    const listEl = el('div', { className: 'comments-list' });
    const comments = data.comments || [];
    if (comments.length === 0) {
      listEl.appendChild(el('p', { className: 'muted-text', style: 'font-size:0.84rem;' }, 'No comments yet. Start the conversation!'));
    } else {
      for (const c of comments) {
        listEl.appendChild(buildCommentRow(c, postId, box, countSpan));
      }
    }

    const input = el('input', {
      type: 'text',
      placeholder: state.user ? 'Write a thoughtful comment…' : 'Log in to add a comment…',
      maxlength: '500',
      'aria-label': 'Add a comment',
    });

    const form = el(
      'form',
      {
        className: 'comment-form',
        onSubmit: async (e) => {
          e.preventDefault();
          if (!requireSignedIn('comment on posts')) return;
          const text = input.value.trim();
          if (!text) return;
          try {
            const res = await apiRequest(`/api/posts/${postId}/comments`, {
              method: 'POST',
              body: { text },
            });
            input.value = '';
            animateCount(countSpan, res.commentsCount);
            await loadAndRenderComments(postId, box, countSpan);
            showToast('Comment added!', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        },
      },
      input,
      el('button', { type: 'submit', className: 'btn btn-soft btn-sm' }, 'Reply')
    );

    box.append(listEl, form);
  } catch (err) {
    box.textContent = '';
    box.appendChild(el('p', { className: 'muted-text' }, err.message));
  }
}

function buildCommentRow(comment, postId, box, countSpan) {
  const canDelete = Boolean(state.user && comment.author?.id === state.user.id);
  return el(
    'div',
    { className: 'comment-row' },
    createAvatar(comment.author, 'avatar-sm'),
    el(
      'div',
      { className: 'comment-bubble' },
      el(
        'div',
        { className: 'comment-bubble-head' },
        el(
          'div',
          { style: 'display:flex; align-items:center; gap:6px;' },
          el(
            'button',
            {
              type: 'button',
              className: 'comment-author-btn',
              onClick: () => openProfileQuickView(comment.author.id),
            },
            comment.author?.fullName || 'User'
          ),
          comment.author?.verified ? createVerifiedBadge() : null,
          el('span', { className: 'comment-time' }, formatRelativeTime(comment.createdAt))
        ),
        canDelete
          ? el(
              'button',
              {
                type: 'button',
                className: 'comment-delete-btn',
                onClick: async () => {
                  const ok = await confirmDialog({
                    title: 'Delete comment?',
                    message: 'Remove your comment from this post?',
                    confirmText: 'Delete',
                    danger: true,
                  });
                  if (!ok) return;
                  try {
                    const res = await apiRequest(`/api/comments/${comment.id}`, { method: 'DELETE' });
                    animateCount(countSpan, res.commentsCount);
                    await loadAndRenderComments(postId, box, countSpan);
                    showToast('Comment removed.', 'info');
                  } catch (err) {
                    showToast(err.message, 'error');
                  }
                },
              },
              'Delete'
            )
          : null
      ),
      el('p', { className: 'comment-text' }, comment.text)
    )
  );
}

/* ==========================================================================
   Follow System
   ========================================================================== */
function applyFollowButtonState(btn, followStatus) {
  const isFollowing = followStatus === 'accepted';
  const isPending = followStatus === 'pending';
  btn.classList.toggle('is-following', isFollowing);
  btn.classList.toggle('is-pending', isPending);
  btn.textContent = isFollowing ? 'Following' : isPending ? 'Requested' : 'Follow';
}

async function handleToggleFollow(targetUserId) {
  if (!requireSignedIn('follow creators')) return null;

  try {
    const res = await apiRequest(`/api/users/${targetUserId}/follow`, { method: 'POST' });
    const followStatus = res.followStatus || (res.isFollowing ? 'accepted' : 'none');

    if (state.user) state.user.followingCount = res.currentFollowingCount;

    document.querySelectorAll(`[data-follow-user-id="${targetUserId}"]`).forEach((btn) => {
      applyFollowButtonState(btn, followStatus);
      if (followStatus !== 'none') {
        btn.classList.remove('just-followed');
        void btn.offsetWidth;
        btn.classList.add('just-followed');
      }
    });

    state.posts.forEach((p) => {
      if (p.author?.id === targetUserId) {
        p.author.isFollowing = res.isFollowing;
        p.author.followStatus = followStatus;
      }
    });

    if (followStatus === 'pending') {
      showToast(`Sent follow request to ${res.targetUser?.fullName || 'this creator'}.`, 'info');
    } else if (followStatus === 'accepted') {
      showToast(`You're now following ${res.targetUser?.fullName || 'this creator'}!`, 'success');
    } else {
      showToast(`Unfollowed ${res.targetUser?.fullName || 'creator'}.`, 'info');
    }

    const profileFollowerCountEl = document.querySelector(`[data-profile-followers="${targetUserId}"]`);
    if (profileFollowerCountEl) animateCount(profileFollowerCountEl, res.targetFollowersCount);

    loadSuggestions();
    return res;
  } catch (err) {
    showToast(err.message, 'error');
    return null;
  }
}

/* ==========================================================================
   Create / Edit Post Modal
   ========================================================================== */
function openPostModal(editPost = null, { focusUpload = false, appendTag = '' } = {}) {
  if (!requireSignedIn('publish a post')) return;

  const dialog = document.getElementById('post-dialog');
  const titleEl = document.getElementById('post-dialog-title');
  const editIdEl = document.getElementById('post-edit-id');
  const captionEl = document.getElementById('post-caption');
  const hashtagsEl = document.getElementById('post-hashtags-input');
  const locationEl = document.getElementById('post-location-input');
  const charCount = document.getElementById('post-char-count');
  const fileInput = document.getElementById('post-image-input');
  const previewBox = document.getElementById('post-image-preview-box');
  const previewImg = document.getElementById('post-image-preview');
  const submitBtn = document.getElementById('post-submit-btn');

  document.getElementById('post-server-error').classList.add('hidden');
  document.getElementById('post-upload-progress-wrap').classList.add('hidden');
  fileInput.value = '';
  state.editPostRemoveImage = false;

  if (editPost) {
    titleEl.textContent = 'Edit Post';
    submitBtn.textContent = 'Save Changes';
    editIdEl.value = editPost.id;
    captionEl.value = editPost.caption || '';
    hashtagsEl.value = '';
    locationEl.value = editPost.location || '';
    if (editPost.image) {
      previewImg.src = editPost.image;
      previewBox.classList.remove('hidden');
    } else {
      previewImg.src = '';
      previewBox.classList.add('hidden');
    }
  } else {
    titleEl.textContent = 'Create Post';
    submitBtn.textContent = 'Publish';
    editIdEl.value = '';
    captionEl.value = '';
    hashtagsEl.value = appendTag || '';
    locationEl.value = '';
    previewImg.src = '';
    previewBox.classList.add('hidden');
  }

  charCount.textContent = `${captionEl.value.length} / 1000`;
  openModal(dialog);

  if (focusUpload) setTimeout(() => fileInput.click(), 180);
}

function previewSelectedPostFile(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showToast('Please choose a valid image file.', 'error');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    document.getElementById('post-image-preview').src = String(reader.result);
    document.getElementById('post-image-preview-box').classList.remove('hidden');
    state.editPostRemoveImage = false;
  };
  reader.readAsDataURL(file);
}

/* ==========================================================================
   Profile Page (Posts Grid, Private Owner Saved Posts, Timeline, About)
   ========================================================================== */
async function openProfileQuickView(userId) {
  const dialog = document.getElementById('profile-quickview-dialog');
  const body = document.getElementById('quickview-body');
  body.textContent = '';
  body.appendChild(el('p', { className: 'muted-text' }, 'Loading profile…'));
  openModal(dialog);

  try {
    const data = await apiRequest(`/api/users/${userId}`);
    const u = data.user;
    const isMe = Boolean(state.user && state.user.id === u.id);

    body.textContent = '';
    body.appendChild(
      el(
        'div',
        { style: 'display:flex; flex-direction:column; gap:14px;' },
        el(
          'div',
          { style: 'display:flex; align-items:center; gap:14px;' },
          createAvatar(u, 'avatar-lg'),
          el(
            'div',
            {},
            el(
              'h1',
              { id: 'quickview-name', style: 'font-size:1.22rem; padding:0; display:flex; align-items:center; gap:6px;' },
              u.fullName,
              u.verified ? createVerifiedBadge() : null
            ),
            el('p', { className: 'muted-text' }, `@${u.username}`),
            el(
              'div',
              { style: 'display:flex; gap:6px; flex-wrap:wrap; margin-top:4px;' },
              u.roleBadge ? el('span', { className: 'role-chip' }, u.roleBadge) : null,
              u.isDemo ? el('span', { className: 'demo-chip' }, 'Demo Creator') : null,
              u.isPrivate ? el('span', { className: 'private-chip' }, 'Private') : null
            )
          )
        ),
        el('p', {}, u.bio || 'No bio added yet.'),
        el(
          'div',
          { style: 'display:flex; gap:18px; padding:12px 0; border-top:1px solid var(--border-subtle); border-bottom:1px solid var(--border-subtle);' },
          el('div', {}, el('strong', {}, String(data.postsCount || 0)), ' ', el('span', { className: 'muted-text' }, 'Posts')),
          el('div', {}, el('strong', { dataset: { profileFollowers: u.id } }, String(u.followersCount)), ' ', el('span', { className: 'muted-text' }, 'Followers')),
          el('div', {}, el('strong', {}, String(u.followingCount)), ' ', el('span', { className: 'muted-text' }, 'Following'))
        ),
        el(
          'div',
          { className: 'dialog-actions' },
          !isMe && !data.isBlockedByMe
            ? (() => {
                const fStatus = u.followStatus || (u.isFollowing ? 'accepted' : 'none');
                return el(
                  'button',
                  {
                    type: 'button',
                    className: `btn-follow ${fStatus === 'accepted' ? 'is-following' : fStatus === 'pending' ? 'is-pending' : ''}`,
                    dataset: { followUserId: u.id },
                    onClick: () => handleToggleFollow(u.id),
                  },
                  fStatus === 'accepted' ? 'Following' : fStatus === 'pending' ? 'Requested' : 'Follow'
                );
              })()
            : null,
          !isMe && !data.isBlockedByMe
            ? el(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-soft btn-sm',
                  onClick: async () => {
                    await closeModal(dialog);
                    startChatWithUser(u.id);
                  },
                },
                'Message'
              )
            : null,
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              onClick: async () => {
                await closeModal(dialog);
                navigateTo('profile', { userId: u.id });
              },
            },
            'Open Full Profile'
          )
        )
      )
    );
  } catch (err) {
    body.textContent = '';
    body.appendChild(el('p', { className: 'muted-text' }, err.message));
  }
}

function buildProfilePostGrid(posts) {
  const grid = el('div', { className: 'profile-post-grid' });
  for (const p of posts) {
    const contentNode = p.image
      ? el('img', { src: p.image, alt: p.caption || 'Creator post', loading: 'lazy' })
      : el('div', { className: 'grid-tile-text' }, el('p', {}, p.caption || 'Editorial note'));

    const overlay = el(
      'div',
      { className: 'grid-tile-overlay' },
      el(
        'span',
        { className: 'grid-tile-stat' },
        svgIcon([{ tag: 'path', attrs: { d: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z' } }]),
        String(p.likesCount || 0)
      ),
      el(
        'span',
        { className: 'grid-tile-stat' },
        svgIcon([{ tag: 'path', attrs: { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' } }]),
        String(p.commentsCount || 0)
      )
    );

    grid.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: 'grid-tile',
          'aria-label': 'Open post details',
          onClick: () => openPostDetailModal(p.id),
        },
        contentNode,
        overlay
      )
    );
  }
  return grid;
}

async function loadProfileView(userId) {
  const container = document.getElementById('profile-container');
  container.textContent = '';
  container.appendChild(createSkeletonFeed(2));

  try {
    const data = await apiRequest(`/api/users/${userId}`);
    const u = data.user;
    const isMe = Boolean(state.user && state.user.id === u.id);
    const posts = data.posts || [];

    let savedPosts = [];
    if (isMe) {
      try {
        const savedRes = await apiRequest('/api/posts?filter=bookmarks&limit=24');
        savedPosts = savedRes.posts || [];
      } catch {
        savedPosts = [];
      }
    }

    const followerCountVal = el('span', { className: 'stat-value', dataset: { profileFollowers: u.id } }, String(u.followersCount));
    const followingCountVal = el('span', { className: 'stat-value' }, String(u.followingCount));

    const bannerEl = el('div', { className: 'profile-banner' });
    if (u.coverImage) {
      bannerEl.appendChild(el('img', { src: u.coverImage, alt: `${u.fullName} cover` }));
    }

    const fStatus = u.followStatus || (u.isFollowing ? 'accepted' : 'none');
    const actionControls = isMe
      ? el('button', { type: 'button', className: 'btn btn-soft btn-sm', onClick: openEditProfileModal }, 'Edit Profile')
      : el(
          'div',
          { className: 'profile-hero-actions' },
          !data.isBlockedByMe
            ? el(
                'button',
                {
                  type: 'button',
                  className: `btn-follow ${fStatus === 'accepted' ? 'is-following' : fStatus === 'pending' ? 'is-pending' : ''}`,
                  dataset: { followUserId: u.id },
                  onClick: () => handleToggleFollow(u.id),
                },
                fStatus === 'accepted' ? 'Following' : fStatus === 'pending' ? 'Requested' : 'Follow'
              )
            : null,
          !data.isBlockedByMe
            ? el(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-soft btn-sm',
                  onClick: () => startChatWithUser(u.id),
                },
                'Message'
              )
            : null,
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              onClick: async () => {
                if (!requireSignedIn('manage block settings')) return;
                const ok = await confirmDialog({
                  title: data.isBlockedByMe ? `Unblock @${u.username}?` : `Block @${u.username}?`,
                  message: data.isBlockedByMe
                    ? 'You will be able to see their posts and message them again.'
                    : 'Blocking removes follow connections and hides posts and messages from this account.',
                  confirmText: data.isBlockedByMe ? 'Unblock' : 'Block User',
                  danger: !data.isBlockedByMe,
                });
                if (!ok) return;
                try {
                  const res = await apiRequest(`/api/users/${u.id}/block`, { method: 'POST' });
                  showToast(res.message, 'info');
                  loadProfileView(u.id);
                  loadRightSidebar();
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            data.isBlockedByMe ? 'Unblock' : 'Block'
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              onClick: () => openReportDialog(u.id, 'user'),
            },
            'Report'
          )
        );

    const heroCard = el(
      'section',
      { className: 'card profile-hero-card' },
      bannerEl,
      el(
        'div',
        { className: 'profile-hero-body' },
        el(
          'div',
          { className: 'profile-top-row' },
          el('div', { className: 'profile-hero-avatar-wrap' }, createAvatar(u, 'avatar-xl')),
          actionControls
        ),
        el(
          'div',
          { className: 'profile-identity' },
          el('h2', {}, u.fullName, u.verified ? createVerifiedBadge() : null),
          el(
            'div',
            { className: 'profile-handle-line' },
            el('span', { className: 'muted-text' }, `@${u.username}`),
            u.roleBadge ? el('span', { className: 'role-chip' }, u.roleBadge) : null,
            u.isDemo ? el('span', { className: 'demo-chip' }, 'Demo Creator') : null,
            u.isPrivate ? el('span', { className: 'private-chip' }, 'Private') : null,
            u.location ? el('span', { className: 'muted-text' }, `· ${u.location}`) : null
          )
        ),
        el('p', { className: 'profile-bio' }, u.bio || 'Sharing thoughts and creative work on Connectly.'),
        u.website
          ? el(
              'a',
              {
                href: u.website,
                target: '_blank',
                rel: 'noopener noreferrer',
                className: 'profile-website-link',
              },
              u.website.replace(/^https?:\/\//i, '')
            )
          : null,
        el(
          'div',
          { className: 'profile-stats-row' },
          el('div', { className: 'stat-btn' }, el('span', { className: 'stat-value' }, String(data.postsCount || 0)), el('span', { className: 'stat-label' }, 'Posts')),
          el(
            'button',
            { type: 'button', className: 'stat-btn', onClick: () => openConnectionsModal(u.id, 'followers', `${u.fullName}'s Followers`) },
            followerCountVal,
            el('span', { className: 'stat-label' }, 'Followers')
          ),
          el(
            'button',
            { type: 'button', className: 'stat-btn', onClick: () => openConnectionsModal(u.id, 'following', `${u.fullName} Following`) },
            followingCountVal,
            el('span', { className: 'stat-label' }, 'Following')
          )
        )
      )
    );

    const gridPanel = el('div', { id: 'profile-panel-grid', role: 'tabpanel', 'aria-labelledby': 'ptab-grid', hidden: state.profileTab !== 'grid' });
    const savedPanel = isMe
      ? el('div', { id: 'profile-panel-saved', role: 'tabpanel', 'aria-labelledby': 'ptab-saved', hidden: state.profileTab !== 'saved' })
      : null;
    const feedPanel = el('div', { id: 'profile-panel-feed', role: 'tabpanel', 'aria-labelledby': 'ptab-feed', hidden: state.profileTab !== 'feed' });
    const aboutPanel = el('div', { id: 'profile-panel-about', role: 'tabpanel', 'aria-labelledby': 'ptab-about', hidden: state.profileTab !== 'about' });

    if (data.isBlockedByMe) {
      const blockedNode = createEmptyState({
        title: 'Account blocked',
        description: `You blocked @${u.username}. Unblock to view their posts and interact again.`,
      });
      gridPanel.appendChild(blockedNode);
      feedPanel.appendChild(blockedNode.cloneNode(true));
    } else if (data.isPrivateRestricted) {
      const privateNode = createEmptyState({
        title: 'This account is private',
        description: `Follow @${u.username} and wait for approval to see their posts.`,
      });
      gridPanel.appendChild(privateNode);
      feedPanel.appendChild(privateNode.cloneNode(true));
    } else if (posts.length === 0) {
      const emptyNode = createEmptyState({
        title: 'No posts published yet',
        description: isMe ? 'Share your first idea, photo, or update with your followers.' : `${u.fullName} hasn't posted yet.`,
        ctaText: isMe ? 'Create Post' : '',
        onCta: isMe ? () => openPostModal() : null,
      });
      gridPanel.appendChild(emptyNode);
      feedPanel.appendChild(emptyNode.cloneNode(true));
    } else {
      gridPanel.appendChild(buildProfilePostGrid(posts));
      const feedStack = el('div', { className: 'feed-list' });
      for (const p of posts) feedStack.appendChild(buildPostCard(p));
      feedPanel.appendChild(feedStack);
    }

    if (savedPanel) {
      if (savedPosts.length === 0) {
        savedPanel.appendChild(
          createEmptyState({
            title: 'No saved posts yet',
            description: 'Only you can see posts you bookmark. Save posts from the feed to collect them here.',
            ctaText: 'Browse Feed',
            onCta: () => navigateTo('home'),
          })
        );
      } else {
        savedPanel.appendChild(buildProfilePostGrid(savedPosts));
      }
    }

    aboutPanel.appendChild(
      el(
        'div',
        { className: 'card section-card' },
        el('h3', {}, 'About Creator'),
        el('p', { className: 'muted-text' }, u.bio || 'No bio added yet.'),
        el('p', { className: 'muted-text' }, `Role: ${u.roleBadge || 'Creator'}`),
        u.location ? el('p', { className: 'muted-text' }, `Location: ${u.location}`) : null,
        el('p', { className: 'muted-text' }, `Joined: ${new Date(u.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`)
      )
    );

    const tabs = [];
    const panels = [gridPanel, feedPanel, aboutPanel];
    if (savedPanel) panels.push(savedPanel);

    const switchProfileTab = (tabKey) => {
      state.profileTab = tabKey;
      tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.ptab === tabKey)));
      gridPanel.hidden = tabKey !== 'grid';
      if (savedPanel) savedPanel.hidden = tabKey !== 'saved';
      feedPanel.hidden = tabKey !== 'feed';
      aboutPanel.hidden = tabKey !== 'about';
    };

    const tabGrid = el(
      'button',
      {
        type: 'button', id: 'ptab-grid', role: 'tab', className: 'profile-tab',
        dataset: { ptab: 'grid' }, 'aria-selected': String(state.profileTab === 'grid'),
        onClick: () => switchProfileTab('grid'),
      },
      svgIcon([
        { tag: 'rect', attrs: { width: '7', height: '7', x: '3', y: '3', rx: '1' } },
        { tag: 'rect', attrs: { width: '7', height: '7', x: '14', y: '3', rx: '1' } },
        { tag: 'rect', attrs: { width: '7', height: '7', x: '14', y: '14', rx: '1' } },
        { tag: 'rect', attrs: { width: '7', height: '7', x: '3', y: '14', rx: '1' } },
      ]),
      'Posts'
    );
    tabs.push(tabGrid);

    if (isMe) {
      const tabSaved = el(
        'button',
        {
          type: 'button', id: 'ptab-saved', role: 'tab', className: 'profile-tab',
          dataset: { ptab: 'saved' }, 'aria-selected': String(state.profileTab === 'saved'),
          onClick: () => switchProfileTab('saved'),
        },
        svgIcon([{ tag: 'path', attrs: { d: 'm19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z' } }]),
        'Saved'
      );
      tabs.push(tabSaved);
    }

    const tabFeed = el(
      'button',
      {
        type: 'button', id: 'ptab-feed', role: 'tab', className: 'profile-tab',
        dataset: { ptab: 'feed' }, 'aria-selected': String(state.profileTab === 'feed'),
        onClick: () => switchProfileTab('feed'),
      },
      svgIcon([
        { tag: 'line', attrs: { x1: '8', x2: '21', y1: '6', y2: '6' } },
        { tag: 'line', attrs: { x1: '8', x2: '21', y1: '12', y2: '12' } },
        { tag: 'line', attrs: { x1: '8', x2: '21', y1: '18', y2: '18' } },
        { tag: 'line', attrs: { x1: '3', x2: '3.01', y1: '6', y2: '6' } },
        { tag: 'line', attrs: { x1: '3', x2: '3.01', y1: '12', y2: '12' } },
        { tag: 'line', attrs: { x1: '3', x2: '3.01', y1: '18', y2: '18' } },
      ]),
      'Timeline'
    );
    tabs.push(tabFeed);

    const tabAbout = el(
      'button',
      {
        type: 'button', id: 'ptab-about', role: 'tab', className: 'profile-tab',
        dataset: { ptab: 'about' }, 'aria-selected': String(state.profileTab === 'about'),
        onClick: () => switchProfileTab('about'),
      },
      svgIcon([
        { tag: 'circle', attrs: { cx: '12', cy: '12', r: '10' } },
        { tag: 'path', attrs: { d: 'M12 16v-4' } },
        { tag: 'path', attrs: { d: 'M12 8h.01' } },
      ]),
      'About'
    );
    tabs.push(tabAbout);

    const tabList = el('div', { className: 'profile-tablist', role: 'tablist', 'aria-label': 'Profile sections' }, ...tabs);

    container.textContent = '';
    container.append(heroCard, tabList, gridPanel, ...(savedPanel ? [savedPanel] : []), feedPanel, aboutPanel);
  } catch (err) {
    container.textContent = '';
    container.appendChild(
      createEmptyState({
        title: 'Profile unavailable',
        description: err.message,
        ctaText: 'Back to Home',
        onCta: () => navigateTo('home'),
      })
    );
  }
}

function openEditProfileModal() {
  if (!requireSignedIn('edit your profile')) return;
  const dialog = document.getElementById('edit-profile-dialog');
  document.getElementById('edit-profile-error').classList.add('hidden');

  const wrap = document.getElementById('edit-avatar-preview-wrap');
  wrap.textContent = '';
  wrap.appendChild(createAvatar(state.user, 'avatar-lg'));

  const coverWrap = document.getElementById('edit-cover-preview-wrap');
  coverWrap.textContent = '';
  if (state.user.coverImage) {
    coverWrap.appendChild(el('img', { src: state.user.coverImage, alt: 'Cover preview' }));
  } else {
    coverWrap.textContent = 'No cover';
  }

  document.getElementById('edit-avatar-input').value = '';
  document.getElementById('edit-cover-input').value = '';
  document.getElementById('edit-fullname').value = state.user.fullName || '';
  document.getElementById('edit-username').value = state.user.username || '';
  document.getElementById('edit-role').value = state.user.roleBadge || '';
  document.getElementById('edit-location').value = state.user.location || '';
  document.getElementById('edit-website').value = state.user.website || '';
  document.getElementById('edit-bio').value = state.user.bio || '';
  document.getElementById('edit-private').checked = Boolean(state.user.isPrivate);

  openModal(dialog);
}

async function openConnectionsModal(userId, type, title) {
  const dialog = document.getElementById('connections-dialog');
  const titleEl = document.getElementById('connections-dialog-title');
  const listEl = document.getElementById('connections-list');
  titleEl.textContent = title;
  listEl.textContent = '';
  listEl.appendChild(el('p', { className: 'muted-text' }, 'Loading…'));
  openModal(dialog);

  try {
    const data = await apiRequest(`/api/users/${userId}/${type}`);
    const users = data.users || [];
    listEl.textContent = '';

    if (data.isPrivateRestricted) {
      listEl.appendChild(el('p', { className: 'muted-text' }, 'This user account is private. Only approved followers can view connections.'));
      return;
    }

    if (users.length === 0) {
      listEl.appendChild(el('p', { className: 'muted-text' }, `No ${type} yet.`));
      return;
    }

    for (const u of users) {
      const isMe = Boolean(state.user && state.user.id === u.id);
      const fStatus = u.followStatus || (u.isFollowing ? 'accepted' : 'none');
      listEl.appendChild(
        el(
          'div',
          { className: 'user-result-row' },
          el(
            'button',
            {
              type: 'button',
              className: 'suggested-user-trigger',
              onClick: async () => {
                await closeModal(dialog);
                navigateTo('profile', { userId: u.id });
              },
            },
            createAvatar(u, 'avatar-sm'),
            el(
              'div',
              { className: 'suggested-user-meta' },
              el('div', { className: 'suggested-user-name' }, u.fullName),
              el('div', { className: 'suggested-user-handle' }, `@${u.username}`)
            )
          ),
          !isMe
            ? el(
                'button',
                {
                  type: 'button',
                  className: `btn-follow ${fStatus === 'accepted' ? 'is-following' : fStatus === 'pending' ? 'is-pending' : ''}`,
                  dataset: { followUserId: u.id },
                  onClick: () => handleToggleFollow(u.id),
                },
                fStatus === 'accepted' ? 'Following' : fStatus === 'pending' ? 'Requested' : 'Follow'
              )
            : null
        )
      );
    }
  } catch (err) {
    listEl.textContent = '';
    listEl.appendChild(el('p', { className: 'muted-text' }, err.message));
  }
}

/* ==========================================================================
   Right Sidebar: Suggestions, Trending Hashtags, Popular Posts
   ========================================================================== */
async function loadSuggestions() {
  const listEl = document.getElementById('suggested-users-list');
  try {
    const data = await apiRequest('/api/users/suggestions');
    const users = data.users || [];
    listEl.textContent = '';

    if (users.length === 0) {
      listEl.appendChild(el('li', { className: 'muted-text', style: 'font-size:0.83rem;' }, 'You follow all featured creators!'));
      return;
    }

    for (const u of users) {
      const fStatus = u.followStatus || (u.isFollowing ? 'accepted' : 'none');
      const followBtn = el(
        'button',
        {
          type: 'button',
          className: `btn-follow ${fStatus === 'accepted' ? 'is-following' : fStatus === 'pending' ? 'is-pending' : ''}`,
          dataset: { followUserId: u.id },
          onClick: () => handleToggleFollow(u.id),
        },
        fStatus === 'accepted' ? 'Following' : fStatus === 'pending' ? 'Requested' : 'Follow'
      );

      listEl.appendChild(
        el(
          'li',
          { className: 'suggested-user-row' },
          el(
            'button',
            { type: 'button', className: 'suggested-user-trigger', onClick: () => openProfileQuickView(u.id) },
            createAvatar(u, 'avatar-sm'),
            el(
              'div',
              { className: 'suggested-user-meta' },
              el('div', { className: 'suggested-user-name' }, u.fullName),
              el('div', { className: 'suggested-user-handle' }, `@${u.username}`)
            )
          ),
          followBtn
        )
      );
    }
  } catch {
    listEl.textContent = '';
  }
}

async function loadRightSidebar() {
  await loadSuggestions();

  const tagsEl = document.getElementById('trending-hashtags-list');
  try {
    const data = await apiRequest('/api/posts/trending-hashtags');
    const tags = data.hashtags || [];
    tagsEl.textContent = '';
    if (tags.length === 0) {
      tagsEl.appendChild(el('span', { className: 'muted-text', style: 'font-size:0.83rem;' }, 'No trending tags yet.'));
    } else {
      for (const item of tags) {
        tagsEl.appendChild(
          el(
            'button',
            {
              type: 'button',
              className: 'hashtag-pill',
              onClick: () => {
                state.activeHashtag = item.tag;
                navigateTo('home', { hashtag: item.tag });
              },
            },
            `#${item.tag}`,
            el('span', { className: 'hashtag-count' }, String(item.count))
          )
        );
      }
    }
  } catch {
    // Ignore widget failure
  }

  const popEl = document.getElementById('popular-posts-list');
  try {
    const data = await apiRequest('/api/posts/popular');
    const posts = data.posts || [];
    popEl.textContent = '';
    for (const p of posts.slice(0, 3)) {
      popEl.appendChild(
        el(
          'li',
          {},
          el(
            'button',
            { type: 'button', className: 'popular-post-item', onClick: () => openPostDetailModal(p.id) },
            el('div', { className: 'popular-post-snippet' }, p.caption || 'Visual post'),
            el('div', { className: 'popular-post-meta' }, el('span', {}, `@${p.author?.username || 'creator'}`), el('span', {}, `${p.likesCount} likes`))
          )
        )
      );
    }
  } catch {
    // Ignore widget failure
  }
}

async function openPostDetailModal(postId) {
  const dialog = document.getElementById('post-detail-dialog');
  const body = document.getElementById('post-detail-body');
  body.textContent = '';
  body.appendChild(el('p', { className: 'muted-text' }, 'Loading post…'));
  openModal(dialog);

  try {
    const data = await apiRequest(`/api/posts/${postId}`);
    body.textContent = '';
    body.appendChild(buildPostCard(data.post, { forceCommentsOpen: true }));
  } catch (err) {
    body.textContent = '';
    body.appendChild(el('p', { className: 'muted-text' }, err.message));
  }
}

/* ==========================================================================
   Notifications (Popover Dropdown + Full Notifications View)
   ========================================================================== */
function formatNotifSentence(n) {
  if (n.type === 'follow') return 'started following you';
  if (n.type === 'follow_request') return 'requested to follow you';
  if (n.type === 'follow_accepted') return 'accepted your follow request';
  if (n.type === 'like') return 'liked your post';
  if (n.type === 'comment') return `commented: "${n.previewText || ''}"`;
  return 'interacted with you';
}

async function fetchNotifications() {
  if (!state.user) return [];
  const data = await apiRequest('/api/notifications');
  state.unreadNotifications = data.unreadCount || 0;
  updateNotificationBadges();
  return data.notifications || [];
}

function renderNotificationList(container, items, { compact = false } = {}) {
  container.textContent = '';
  if (!state.user) return;
  if (items.length === 0) {
    container.appendChild(el('p', { className: 'muted-text', style: 'padding:12px; text-align:center;' }, 'You’re all caught up!'));
    return;
  }

  const sliced = compact ? items.slice(0, 6) : items;
  for (const n of sliced) {
    const bodyChildren = [
      el('strong', {}, n.sender?.fullName || 'Someone'),
      ' ',
      formatNotifSentence(n),
      el('span', { className: 'notif-time' }, formatRelativeTime(n.createdAt)),
    ];

    if (n.type === 'follow_request' && n.sender?.id) {
      bodyChildren.push(
        el(
          'div',
          { className: 'notif-request-actions' },
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              onClick: async (e) => {
                e.stopPropagation();
                try {
                  const res = await apiRequest(`/api/users/${n.sender.id}/follow-request/accept`, { method: 'POST' });
                  showToast(res.message || 'Follow request accepted.', 'success');
                  if (state.user) state.user.followersCount = res.followersCount ?? state.user.followersCount;
                  loadNotificationsPopover();
                  if (state.currentNav === 'notifications') loadNotificationsPage();
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            'Accept'
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              onClick: async (e) => {
                e.stopPropagation();
                try {
                  const res = await apiRequest(`/api/users/${n.sender.id}/follow-request/reject`, { method: 'POST' });
                  showToast(res.message || 'Follow request declined.', 'info');
                  loadNotificationsPopover();
                  if (state.currentNav === 'notifications') loadNotificationsPage();
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            'Decline'
          )
        )
      );
    }

    const mainBtn = el(
      'button',
      {
        type: 'button',
        className: 'notif-row-main',
        onClick: async () => {
          if (!n.read) {
            try {
              const res = await apiRequest(`/api/notifications/${n.id}/read`, { method: 'PUT' });
              state.unreadNotifications = res.unreadCount ?? Math.max(0, state.unreadNotifications - 1);
              updateNotificationBadges();
            } catch {
              // Ignore
            }
          }
          const pop = document.getElementById('notif-popover');
          if (pop?.matches?.(':popover-open')) pop.hidePopover();
          if (n.post?.id) openPostDetailModal(n.post.id);
          else if (n.sender?.id) openProfileQuickView(n.sender.id);
        },
      },
      createAvatar(n.sender, 'avatar-sm'),
      el('div', { className: 'notif-body' }, ...bodyChildren)
    );

    const dismissBtn = el(
      'button',
      {
        type: 'button',
        className: 'notif-dismiss-btn',
        'aria-label': 'Delete notification',
        onClick: async (e) => {
          e.stopPropagation();
          try {
            const res = await apiRequest(`/api/notifications/${n.id}`, { method: 'DELETE' });
            state.unreadNotifications = res.unreadCount ?? state.unreadNotifications;
            updateNotificationBadges();
            rowCard.remove();
          } catch (err) {
            showToast(err.message, 'error');
          }
        },
      },
      svgIcon([
        { tag: 'path', attrs: { d: 'M18 6 6 18' } },
        { tag: 'path', attrs: { d: 'm6 6 12 12' } },
      ])
    );

    const rowCard = el('div', { className: `notif-row-card ${n.read ? '' : 'is-unread'}` }, mainBtn, dismissBtn);
    container.appendChild(rowCard);
  }
}

async function loadNotificationsPopover() {
  const list = document.getElementById('notif-popover-list');
  if (!state.user) return;
  list.textContent = '';
  list.appendChild(el('p', { className: 'muted-text', style: 'padding:10px;' }, 'Loading…'));
  try {
    const items = await fetchNotifications();
    renderNotificationList(list, items, { compact: true });
  } catch (err) {
    list.textContent = '';
    list.appendChild(el('p', { className: 'muted-text' }, err.message));
  }
}

async function loadNotificationsPage() {
  const list = document.getElementById('notifications-page-list');
  list.textContent = '';
  list.appendChild(el('p', { className: 'muted-text' }, 'Loading notifications…'));
  try {
    const items = await fetchNotifications();
    renderNotificationList(list, items, { compact: false });
  } catch (err) {
    list.textContent = '';
    list.appendChild(el('p', { className: 'muted-text' }, err.message));
  }
}

async function markAllNotificationsRead() {
  if (!state.user) return;
  try {
    await apiRequest('/api/notifications/read-all', { method: 'PUT' });
    state.unreadNotifications = 0;
    updateNotificationBadges();
    loadNotificationsPopover();
    if (state.currentNav === 'notifications') loadNotificationsPage();
    showToast('All notifications marked as read.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/* ==========================================================================
   Direct Messages (MongoDB-Backed Conversations)
   ========================================================================== */
async function syncUnreadMessagesCount() {
  if (!state.user) return;
  try {
    const data = await apiRequest('/api/messages/conversations');
    state.conversations = data.conversations || [];
    state.unreadMessages = data.totalUnread || 0;
    updateMessageBadges();
  } catch {
    // Non-blocking background sync
  }
}

async function openConversationById(conversationId) {
  const paneHead = document.getElementById('chat-pane-head');
  const scrollBox = document.getElementById('chat-messages-scroll');
  state.activeConversationId = conversationId;
  renderConversationSidebar();

  try {
    const data = await apiRequest(`/api/messages/conversations/${conversationId}`);
    const other = data.conversation?.participant;
    state.activeChatMessages = data.messages || [];

    const convEntry = state.conversations.find((c) => c.id === conversationId);
    if (convEntry) {
      state.unreadMessages = Math.max(0, state.unreadMessages - (convEntry.unreadCount || 0));
      convEntry.unreadCount = 0;
      updateMessageBadges();
      renderConversationSidebar();
    }

    paneHead.textContent = '';
    if (other) {
      paneHead.append(
        createAvatar(other, 'avatar-sm'),
        el(
          'div',
          { style: 'flex:1; min-width:0;' },
          el('strong', {}, other.fullName),
          el('div', { className: 'muted-text', style: 'font-size:0.77rem;' }, `@${other.username}${other.roleBadge ? ` · ${other.roleBadge}` : ''}`)
        ),
        el(
          'button',
          { type: 'button', className: 'btn btn-ghost btn-sm', onClick: () => navigateTo('profile', { userId: other.id }) },
          'Profile'
        )
      );
    }

    scrollBox.textContent = '';
    if (state.activeChatMessages.length === 0) {
      scrollBox.appendChild(
        el(
          'div',
          { className: 'chat-empty-state' },
          el('p', { className: 'muted-text' }, `Say hello to ${other?.fullName || 'this creator'} to start your conversation.`)
        )
      );
    } else {
      for (const m of state.activeChatMessages) {
        scrollBox.appendChild(
          el(
            'div',
            { className: `chat-bubble ${m.isMine ? 'outgoing' : 'incoming'}` },
            el('span', {}, m.text),
            el('span', { className: 'chat-bubble-time' }, formatRelativeTime(m.createdAt))
          )
        );
      }
    }
    scrollBox.scrollTop = scrollBox.scrollHeight;
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderConversationSidebar() {
  const threadList = document.getElementById('messages-thread-list');
  threadList.textContent = '';

  if (state.conversations.length === 0) {
    threadList.appendChild(
      el('li', { className: 'muted-text', style: 'padding:16px; font-size:0.84rem;' }, 'No conversations yet. Click "New Chat" to message someone.')
    );
    return;
  }

  for (const conv of state.conversations) {
    const other = conv.participant || { fullName: 'Creator', username: 'user' };
    threadList.appendChild(
      el(
        'li',
        {},
        el(
          'button',
          {
            type: 'button',
            className: `thread-btn ${conv.id === state.activeConversationId ? 'is-active' : ''}`,
            onClick: () => openConversationById(conv.id),
          },
          el(
            'div',
            { style: 'display:flex; align-items:center; gap:10px; min-width:0; flex:1;' },
            createAvatar(other, 'avatar-sm'),
            el(
              'div',
              { className: 'thread-meta' },
              el('div', { className: 'thread-name' }, other.fullName),
              el('div', { className: 'thread-preview' }, conv.lastMessageText || `@${other.username}`)
            )
          ),
          conv.unreadCount > 0 ? el('span', { className: 'thread-unread-pill' }, String(conv.unreadCount)) : null
        )
      )
    );
  }
}

async function loadMessagesView() {
  const paneHead = document.getElementById('chat-pane-head');
  const scrollBox = document.getElementById('chat-messages-scroll');

  try {
    const data = await apiRequest('/api/messages/conversations');
    state.conversations = data.conversations || [];
    state.unreadMessages = data.totalUnread || 0;
    updateMessageBadges();
    renderConversationSidebar();

    if (state.conversations.length === 0) {
      state.activeConversationId = null;
      paneHead.textContent = '';
      paneHead.appendChild(el('span', { className: 'muted-text' }, 'Direct Inbox'));
      scrollBox.textContent = '';
      scrollBox.appendChild(
        el(
          'div',
          { className: 'chat-empty-state' },
          el('h3', {}, 'Your Inbox'),
          el('p', { className: 'muted-text', style: 'margin-top:6px;' }, 'Start a private conversation with any creator on Connectly.')
        )
      );
      return;
    }

    const validActive = state.conversations.some((c) => c.id === state.activeConversationId);
    const targetId = validActive ? state.activeConversationId : state.conversations[0].id;
    await openConversationById(targetId);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function startChatWithUser(recipientId) {
  if (!requireSignedIn('send direct messages')) return;
  try {
    const res = await apiRequest('/api/messages/conversations', {
      method: 'POST',
      body: { recipientId },
    });
    if (res.conversation?.id) {
      state.activeConversationId = res.conversation.id;
      await navigateTo('messages');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

let newChatSearchTimer;
async function loadNewChatCandidates(query = '') {
  const container = document.getElementById('new-chat-results');
  container.textContent = '';
  container.appendChild(el('p', { className: 'muted-text' }, 'Finding creators…'));
  try {
    const data = await apiRequest(`/api/users/search?q=${encodeURIComponent(query)}`);
    const users = (data.users || []).filter((u) => !state.user || u.id !== state.user.id);
    container.textContent = '';
    if (users.length === 0) {
      container.appendChild(el('p', { className: 'muted-text' }, 'No matching creators found.'));
      return;
    }
    for (const u of users) {
      container.appendChild(
        el(
          'div',
          { className: 'connection-row' },
          el(
            'div',
            { className: 'suggested-user-trigger' },
            createAvatar(u, 'avatar-sm'),
            el(
              'div',
              { className: 'suggested-user-meta' },
              el('div', { className: 'suggested-user-name' }, u.fullName),
              el('div', { className: 'suggested-user-handle' }, `@${u.username}`)
            )
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              onClick: async () => {
                await closeModal(document.getElementById('new-chat-dialog'));
                startChatWithUser(u.id);
              },
            },
            'Message'
          )
        )
      );
    }
  } catch (err) {
    container.textContent = '';
    container.appendChild(el('p', { className: 'muted-text' }, err.message));
  }
}

function openNewChatModal() {
  if (!requireSignedIn('start a new chat')) return;
  const input = document.getElementById('new-chat-search-input');
  input.value = '';
  openModal(document.getElementById('new-chat-dialog'));
  loadNewChatCandidates('');
}

/* ==========================================================================
   Live Search Overlay
   ========================================================================== */
let searchDebounce;
function openSearchModal() {
  const dialog = document.getElementById('search-dialog');
  const input = document.getElementById('live-search-input');
  openModal(dialog);
  runLiveSearch(input.value.trim());
}

async function runLiveSearch(query) {
  const container = document.getElementById('search-results-container');
  container.textContent = '';
  container.appendChild(el('p', { className: 'muted-text' }, 'Searching Connectly…'));

  try {
    const [usersRes, postsRes] = await Promise.all([
      apiRequest(`/api/users/search?q=${encodeURIComponent(query)}`),
      query ? apiRequest(`/api/posts?q=${encodeURIComponent(query)}&limit=4`) : Promise.resolve({ posts: [] }),
    ]);

    container.textContent = '';
    const users = usersRes.users || [];
    const posts = postsRes.posts || [];

    if (users.length === 0 && posts.length === 0) {
      container.appendChild(el('p', { className: 'muted-text', style: 'padding:12px;' }, `No results found for "${query}".`));
      return;
    }

    if (users.length > 0) {
      container.appendChild(el('h2', { style: 'font-size:0.84rem; color:var(--text-secondary); margin-top:4px;' }, 'Creators'));
      for (const u of users) {
        const isMe = Boolean(state.user && state.user.id === u.id);
        container.appendChild(
          el(
            'div',
            { className: 'user-result-row' },
            el(
              'button',
              {
                type: 'button',
                className: 'suggested-user-trigger',
                onClick: async () => {
                  await closeModal(document.getElementById('search-dialog'));
                  navigateTo('profile', { userId: u.id });
                },
              },
              createAvatar(u, 'avatar-sm'),
              el(
                'div',
                { className: 'suggested-user-meta' },
                el('div', { className: 'suggested-user-name' }, u.fullName),
                el('div', { className: 'suggested-user-handle' }, `@${u.username}${u.roleBadge ? ` · ${u.roleBadge}` : ''}`)
              )
            ),
            !isMe
              ? (() => {
                  const fStatus = u.followStatus || (u.isFollowing ? 'accepted' : 'none');
                  return el(
                    'button',
                    {
                      type: 'button',
                      className: `btn-follow ${fStatus === 'accepted' ? 'is-following' : fStatus === 'pending' ? 'is-pending' : ''}`,
                      dataset: { followUserId: u.id },
                      onClick: () => handleToggleFollow(u.id),
                    },
                    fStatus === 'accepted' ? 'Following' : fStatus === 'pending' ? 'Requested' : 'Follow'
                  );
                })()
              : null
          )
        );
      }
    }

    if (posts.length > 0) {
      container.appendChild(el('h2', { style: 'font-size:0.84rem; color:var(--text-secondary); margin-top:8px;' }, 'Matching Posts'));
      for (const p of posts) {
        container.appendChild(
          el(
            'button',
            {
              type: 'button',
              className: 'popular-post-item',
              onClick: async () => {
                await closeModal(document.getElementById('search-dialog'));
                openPostDetailModal(p.id);
              },
            },
            el('div', { className: 'popular-post-snippet' }, p.caption || 'Photo post'),
            el('div', { className: 'popular-post-meta' }, el('span', {}, `@${p.author?.username}`), el('span', {}, formatRelativeTime(p.createdAt)))
          )
        );
      }
    }
  } catch (err) {
    container.textContent = '';
    container.appendChild(el('p', { className: 'muted-text' }, err.message));
  }
}

/* ==========================================================================
   Settings Privacy & Account Cards
   ========================================================================== */
async function renderSettingsPrivacyCard() {
  const card = document.getElementById('settings-privacy-card');
  if (!card) return;
  card.textContent = '';
  if (!state.user) return;

  const privateCheckbox = el('input', { type: 'checkbox', id: 'setting-private-toggle', checked: Boolean(state.user.isPrivate) });
  privateCheckbox.addEventListener('change', async () => {
    try {
      const res = await apiRequest('/api/users/me', {
        method: 'PUT',
        body: { isPrivate: privateCheckbox.checked },
      });
      state.user = res.user;
      showToast(state.user.isPrivate ? 'Account set to private.' : 'Account set to public.', 'success');
    } catch (err) {
      privateCheckbox.checked = !privateCheckbox.checked;
      showToast(err.message, 'error');
    }
  });

  const blockedWrap = el('div', { className: 'settings-list', style: 'margin-top:12px;' });
  blockedWrap.appendChild(el('p', { className: 'muted-text', style: 'font-size:0.84rem;' }, 'Loading blocked accounts…'));

  card.append(
    el('h2', {}, 'Privacy & Safety'),
    el(
      'div',
      { className: 'settings-list' },
      el(
        'label',
        { className: 'setting-toggle-row', htmlFor: 'setting-private-toggle' },
        el(
          'span',
          {},
          el('strong', {}, 'Private Account'),
          el('small', {}, 'Only approved followers can view your posts and follow lists')
        ),
        privateCheckbox
      )
    ),
    el('h3', { style: 'font-size:0.95rem; margin-top:14px;' }, 'Blocked Accounts'),
    blockedWrap
  );

  try {
    const data = await apiRequest('/api/users/me/blocked');
    const blockedUsers = data.users || [];
    blockedWrap.textContent = '';
    if (blockedUsers.length === 0) {
      blockedWrap.appendChild(el('p', { className: 'muted-text', style: 'font-size:0.84rem;' }, 'You have not blocked any accounts.'));
    } else {
      for (const bu of blockedUsers) {
        blockedWrap.appendChild(
          el(
            'div',
            { className: 'blocked-user-row' },
            el(
              'div',
              { style: 'display:flex; align-items:center; gap:10px;' },
              createAvatar(bu, 'avatar-sm'),
              el('div', {}, el('strong', {}, bu.fullName), el('div', { className: 'muted-text', style: 'font-size:0.78rem;' }, `@${bu.username}`))
            ),
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-soft btn-sm',
                onClick: async () => {
                  try {
                    const res = await apiRequest(`/api/users/${bu.id}/block`, { method: 'POST' });
                    showToast(res.message, 'info');
                    renderSettingsPrivacyCard();
                  } catch (err) {
                    showToast(err.message, 'error');
                  }
                },
              },
              'Unblock'
            )
          )
        );
      }
    }
  } catch {
    blockedWrap.textContent = '';
  }
}

function renderSettingsAccountCard() {
  const card = document.getElementById('settings-account-card');
  if (!card) return;
  card.textContent = '';

  if (state.user) {
    card.append(
      el('h2', {}, 'Account'),
      el('p', { className: 'muted-text' }, `Signed in as ${state.user.fullName} (@${state.user.username})`),
      el(
        'div',
        { style: 'display:flex; gap:10px; flex-wrap:wrap;' },
        el('button', { type: 'button', className: 'btn btn-soft btn-sm', onClick: openEditProfileModal }, 'Edit Profile'),
        el('button', { type: 'button', className: 'btn btn-danger btn-sm', onClick: handleLogout }, 'Log Out')
      )
    );
  }
}

/* ==========================================================================
   Event Wiring & Bootstrap
   ========================================================================== */
async function enterAuthenticatedApp() {
  showAppShell();
  updateUserChrome();

  await Promise.all([
    loadStories(),
    loadPosts({ reset: true }),
    loadRightSidebar(),
    syncUnreadMessagesCount(),
  ]);

  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(() => {
    if (!state.user || document.hidden) return;
    fetchNotifications().catch(() => {});
    syncUnreadMessagesCount().catch(() => {});
  }, 15000);
}

function wireEvents() {
  initDialogInfrastructure();
  initAccessibleValidation();

  document.getElementById('story-dialog').addEventListener('close', stopStoryTimer);

  // Auth Screen View Switchers
  document.getElementById('go-register-btn').addEventListener('click', () => switchAuthView('register'));
  document.getElementById('go-forgot-btn').addEventListener('click', () => switchAuthView('forgot'));
  document.getElementById('go-login-from-reg-btn').addEventListener('click', () => switchAuthView('login'));
  document.getElementById('go-login-from-forgot-btn').addEventListener('click', () => switchAuthView('login'));

  document.getElementById('page-fill-demo-btn').addEventListener('click', () => {
    document.getElementById('page-login-identifier').value = 'aria@connectly.app';
    document.getElementById('page-login-password').value = 'Password123!';
  });

  // Password visibility toggles (auth screen + anywhere)
  document.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.togglePw);
      const shown = target.type === 'text';
      target.type = shown ? 'password' : 'text';
      btn.setAttribute('aria-pressed', String(!shown));
      btn.textContent = shown ? 'Show' : 'Hide';
    });
  });

  // Signup Avatar Preview
  const regAvatarInput = document.getElementById('page-reg-avatar');
  regAvatarInput.addEventListener('change', () => {
    const file = regAvatarInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const preview = document.getElementById('page-reg-avatar-preview');
      preview.textContent = '';
      preview.appendChild(el('img', { src: String(reader.result), alt: 'Selected profile avatar' }));
    };
    reader.readAsDataURL(file);
  });

  // Live Username Availability Check
  let usernameTimer;
  const regUsernameInput = document.getElementById('page-reg-username');
  const regUsernameStatus = document.getElementById('page-reg-username-status');
  regUsernameInput.addEventListener('input', () => {
    clearTimeout(usernameTimer);
    const val = regUsernameInput.value.trim().toLowerCase().replace(/^@/, '');
    if (!val) {
      regUsernameStatus.textContent = '';
      regUsernameStatus.className = 'username-status';
      regUsernameInput.setCustomValidity('');
      return;
    }
    usernameTimer = setTimeout(async () => {
      try {
        const res = await apiRequest(`/api/auth/check-username?username=${encodeURIComponent(val)}`);
        regUsernameStatus.textContent = res.message;
        regUsernameStatus.className = `username-status ${res.available ? 'is-ok' : 'is-bad'}`;
        regUsernameInput.setCustomValidity(res.available ? '' : res.message);
      } catch {
        regUsernameStatus.textContent = '';
      }
    }, 280);
  });

  // Password Strength Indicator & Confirm Password Match
  const regPwInput = document.getElementById('page-reg-password');
  const regConfirmInput = document.getElementById('page-reg-confirm');
  const strengthFill = document.getElementById('page-reg-strength-fill');
  const strengthText = document.getElementById('page-reg-strength-text');

  function syncConfirmPassword() {
    if (!regConfirmInput.value) {
      regConfirmInput.setCustomValidity('');
      return;
    }
    regConfirmInput.setCustomValidity(
      regConfirmInput.value === regPwInput.value ? '' : 'Passwords do not match.'
    );
  }

  regPwInput.addEventListener('input', () => {
    const v = regPwInput.value;
    let score = 0;
    if (v.length >= 6) score += 1;
    if (v.length >= 10) score += 1;
    if (/[A-Z]/.test(v) && /[0-9]/.test(v)) score += 1;
    if (/[^A-Za-z0-9]/.test(v)) score += 1;

    const widths = ['0%', '30%', '55%', '80%', '100%'];
    const labels = ['Password strength', 'Weak — add more characters', 'Fair — add numbers or uppercase', 'Good password', 'Strong password'];
    const colors = ['var(--border-subtle)', 'var(--danger)', 'var(--accent-primary)', 'var(--accent-secondary)', 'var(--accent-success)'];
    strengthFill.style.width = widths[score];
    strengthFill.style.backgroundColor = colors[score];
    strengthText.textContent = v ? labels[score] : labels[0];
    syncConfirmPassword();
  });
  regConfirmInput.addEventListener('input', syncConfirmPassword);

  // Page Login Submit
  document.getElementById('page-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const errBox = document.getElementById('page-login-error');
    errBox.classList.add('hidden');
    if (!form.reportValidity()) return;

    const btn = document.getElementById('page-login-submit');
    const remember = document.getElementById('page-login-remember').checked;
    btn.disabled = true;
    btn.textContent = 'Logging in…';

    try {
      const res = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: {
          identifier: document.getElementById('page-login-identifier').value.trim(),
          password: document.getElementById('page-login-password').value,
        },
      });
      setToken(res.token, { remember });
      state.user = res.user;
      state.unreadNotifications = res.unreadNotifications || 0;
      showToast(`Welcome back, ${res.user.fullName}!`, 'success');
      await enterAuthenticatedApp();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Log In';
    }
  });

  // Page Signup Submit (multipart FormData with optional avatar)
  document.getElementById('page-register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    syncConfirmPassword();
    const form = e.currentTarget;
    const errBox = document.getElementById('page-reg-error');
    errBox.classList.add('hidden');
    if (!form.reportValidity()) return;

    const btn = document.getElementById('page-reg-submit');
    btn.disabled = true;
    btn.textContent = 'Creating account…';

    try {
      const fd = new FormData();
      fd.append('fullName', document.getElementById('page-reg-fullname').value.trim());
      fd.append('username', regUsernameInput.value.trim());
      fd.append('email', document.getElementById('page-reg-email').value.trim());
      fd.append('password', regPwInput.value);
      if (regAvatarInput.files?.[0]) {
        fd.append('avatar', regAvatarInput.files[0]);
      }

      const res = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setToken(res.token, { remember: true });
      state.user = res.user;
      state.unreadNotifications = 0;
      showToast(`Welcome to Connectly, ${res.user.fullName}!`, 'success');
      await enterAuthenticatedApp();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create Account';
    }
  });

  // Forgot Password Submit (Honest server response)
  document.getElementById('page-forgot-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fb = document.getElementById('page-forgot-feedback');
    fb.classList.add('hidden');
    fb.classList.remove('is-success');
    if (!form.reportValidity()) return;

    const btn = document.getElementById('page-forgot-submit');
    btn.disabled = true;
    btn.textContent = 'Checking…';

    try {
      const res = await apiRequest('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: document.getElementById('page-forgot-email').value.trim() },
      });
      fb.textContent = res.message;
      fb.classList.add('is-success');
      fb.classList.remove('hidden');
    } catch (err) {
      fb.textContent = err.message;
      fb.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Request Password Reset';
    }
  });

  // Navigation buttons
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.nav === 'home') state.activeHashtag = '';
      navigateTo(btn.dataset.nav);
    });
  });

  // Theme toggles
  document.getElementById('auth-theme-btn').addEventListener('click', toggleQuickTheme);
  document.getElementById('desktop-theme-btn').addEventListener('click', toggleQuickTheme);
  document.getElementById('mobile-theme-btn').addEventListener('click', toggleQuickTheme);
  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => applyThemePreference(btn.dataset.themeChoice));
  });
  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') applyThemePreference(getThemePreference());
  });

  // Splash intro setting toggle & replay
  const introToggle = document.getElementById('pref-show-intro');
  try {
    introToggle.checked = localStorage.getItem('connectly_skip_intro') !== '1';
  } catch {
    introToggle.checked = true;
  }
  introToggle.addEventListener('change', () => {
    try {
      if (introToggle.checked) localStorage.removeItem('connectly_skip_intro');
      else localStorage.setItem('connectly_skip_intro', '1');
      showToast(introToggle.checked ? 'Intro animation enabled on launch.' : 'Intro animation hidden on launch.', 'info');
    } catch {
      // Ignore
    }
  });
  document.getElementById('replay-splash-btn').addEventListener('click', () => runSplashIntro({ force: true }));

  // Search triggers
  document.getElementById('sidebar-search-btn').addEventListener('click', openSearchModal);
  document.getElementById('desktop-search-btn').addEventListener('click', openSearchModal);
  document.getElementById('mobile-search-btn').addEventListener('click', openSearchModal);
  document.getElementById('discover-people-btn').addEventListener('click', openSearchModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !e.target.matches('input, textarea, select') && !document.querySelector('dialog[open]') && state.user) {
      e.preventDefault();
      openSearchModal();
    }
  });
  document.getElementById('live-search-input').addEventListener('input', (e) => {
    clearTimeout(searchDebounce);
    const val = e.target.value.trim();
    searchDebounce = setTimeout(() => runLiveSearch(val), 220);
  });

  // Explore Search Input
  let exploreDebounce;
  document.getElementById('explore-search-input').addEventListener('input', (e) => {
    clearTimeout(exploreDebounce);
    state.exploreQuery = e.target.value.trim();
    exploreDebounce = setTimeout(() => loadExploreView(), 240);
  });

  // Feed Scope Tabs
  document.querySelectorAll('[data-feed-scope]').forEach((tab) => {
    tab.addEventListener('click', () => {
      if (tab.dataset.feedScope === 'following' && !requireSignedIn('view your Following feed')) return;
      state.feedScope = tab.dataset.feedScope;
      document.querySelectorAll('[data-feed-scope]').forEach((t) => {
        const active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });
      loadPosts({ reset: true });
    });
  });

  document.getElementById('clear-filter-btn').addEventListener('click', () => {
    state.activeHashtag = '';
    loadPosts({ reset: true });
  });

  // Load more & Infinite scroll sentinel
  const loadMoreBtn = document.getElementById('load-more-btn');
  loadMoreBtn.addEventListener('click', () => {
    if (!state.hasMore || state.loadingFeed) return;
    state.page += 1;
    loadPosts({ reset: false });
  });

  const sentinel = document.getElementById('feed-sentinel');
  const sentinelObserver = new IntersectionObserver(
    (entries) => {
      if (entries[0]?.isIntersecting && state.hasMore && !state.loadingFeed && state.currentNav === 'home') {
        state.page += 1;
        loadPosts({ reset: false });
      }
    },
    { rootMargin: '260px' }
  );
  sentinelObserver.observe(sentinel);

  // Create Post triggers
  document.getElementById('sidebar-create-btn').addEventListener('click', () => openPostModal());
  document.getElementById('mobile-create-btn').addEventListener('click', () => openPostModal());
  document.getElementById('inline-composer-trigger').addEventListener('click', () => openPostModal());
  document.getElementById('inline-open-post-btn').addEventListener('click', () => openPostModal());
  document.getElementById('inline-photo-trigger').addEventListener('click', () => openPostModal(null, { focusUpload: true }));
  document.getElementById('inline-tag-trigger').addEventListener('click', () => openPostModal(null, { appendTag: '#connectly' }));

  // Post Form & Image Upload Preview + Progress
  const captionInput = document.getElementById('post-caption');
  captionInput.addEventListener('input', () => {
    document.getElementById('post-char-count').textContent = `${captionInput.value.length} / 1000`;
  });

  document.querySelectorAll('[data-insert-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const hashtagsEl = document.getElementById('post-hashtags-input');
      const tag = btn.dataset.insertTag;
      if (!hashtagsEl.value.includes(tag)) {
        hashtagsEl.value = hashtagsEl.value ? `${hashtagsEl.value.trim()} ${tag}` : tag;
      }
      hashtagsEl.focus();
    });
  });

  const postImageInput = document.getElementById('post-image-input');
  postImageInput.addEventListener('change', () => previewSelectedPostFile(postImageInput.files?.[0]));

  const dropzone = document.getElementById('post-upload-dropzone');
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      const dt = new DataTransfer();
      dt.items.add(file);
      postImageInput.files = dt.files;
      previewSelectedPostFile(file);
    }
  });

  document.getElementById('remove-post-image-btn').addEventListener('click', () => {
    postImageInput.value = '';
    document.getElementById('post-image-preview').src = '';
    document.getElementById('post-image-preview-box').classList.add('hidden');
    state.editPostRemoveImage = true;
  });

  document.getElementById('post-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBanner = document.getElementById('post-server-error');
    errBanner.classList.add('hidden');

    const editId = document.getElementById('post-edit-id').value;
    let caption = captionInput.value.trim();
    const rawTags = document.getElementById('post-hashtags-input').value.trim();
    if (rawTags) {
      const normalized = rawTags
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((t) => (t.startsWith('#') ? t : `#${t}`))
        .filter((t) => !caption.toLowerCase().includes(t.toLowerCase()));
      if (normalized.length > 0) {
        caption = caption ? `${caption}\n${normalized.join(' ')}` : normalized.join(' ');
      }
    }

    const file = postImageInput.files?.[0];
    const hasExistingImg = !document.getElementById('post-image-preview-box').classList.contains('hidden');

    if (!caption && !file && !hasExistingImg) {
      errBanner.textContent = 'Please add a caption or attach a photo before publishing.';
      errBanner.classList.remove('hidden');
      return;
    }

    const formData = new FormData();
    formData.append('caption', caption);
    formData.append('location', document.getElementById('post-location-input').value.trim());
    if (file) formData.append('image', file);
    if (editId && state.editPostRemoveImage && !file) {
      formData.append('removeImage', 'true');
    }

    const submitBtn = document.getElementById('post-submit-btn');
    const progressWrap = document.getElementById('post-upload-progress-wrap');
    const progressBar = document.getElementById('post-upload-progress');
    submitBtn.disabled = true;
    progressWrap.classList.remove('hidden');
    progressBar.value = 45;

    try {
      if (editId) {
        await apiRequest(`/api/posts/${editId}`, { method: 'PUT', body: formData, isFormData: true });
        progressBar.value = 100;
        showToast('Post updated!', 'success');
      } else {
        await apiRequest('/api/posts', { method: 'POST', body: formData, isFormData: true });
        progressBar.value = 100;
        showToast('Post published to Connectly!', 'success');
      }
      await closeModal(document.getElementById('post-dialog'));
      refreshCurrentView();
    } catch (err) {
      errBanner.textContent = err.message;
      errBanner.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      progressWrap.classList.add('hidden');
    }
  });

  // Report Post / Account Form
  document.getElementById('report-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const targetId = document.getElementById('report-post-id').value;
    const targetType = document.getElementById('report-target-type').value || 'post';
    if (!targetId) return;
    const reason = e.currentTarget.querySelector('input[name="reason"]:checked')?.value || 'inappropriate';
    try {
      const endpoint = targetType === 'user' ? `/api/users/${targetId}/report` : `/api/posts/${targetId}/report`;
      const res = await apiRequest(endpoint, { method: 'POST', body: { reason } });
      await closeModal(document.getElementById('report-dialog'));
      showToast(res.message || 'Report submitted.', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Create Story Form & Preview
  const storyImageInput = document.getElementById('story-image-input');
  storyImageInput.addEventListener('change', () => {
    const file = storyImageInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      document.getElementById('story-image-preview').src = String(reader.result);
      document.getElementById('story-image-preview-box').classList.remove('hidden');
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('remove-story-image-btn').addEventListener('click', () => {
    storyImageInput.value = '';
    document.getElementById('story-image-preview').src = '';
    document.getElementById('story-image-preview-box').classList.add('hidden');
  });

  document.getElementById('create-story-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('create-story-error');
    errBox.classList.add('hidden');
    const file = storyImageInput.files?.[0];
    if (!file) {
      errBox.textContent = 'Please select an image for your story.';
      errBox.classList.remove('hidden');
      return;
    }

    const fd = new FormData();
    fd.append('image', file);
    fd.append('textOverlay', document.getElementById('story-text-input').value.trim());

    const submitBtn = document.getElementById('story-submit-btn');
    submitBtn.disabled = true;
    try {
      await apiRequest('/api/stories', { method: 'POST', body: fd, isFormData: true });
      await closeModal(document.getElementById('create-story-dialog'));
      showToast('Story published for 24 hours!', 'success');
      await loadStories();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Edit Profile Form
  const editAvatarInput = document.getElementById('edit-avatar-input');
  editAvatarInput.addEventListener('change', () => {
    const file = editAvatarInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const wrap = document.getElementById('edit-avatar-preview-wrap');
      wrap.textContent = '';
      wrap.appendChild(createAvatar({ fullName: state.user?.fullName, avatar: String(reader.result) }, 'avatar-lg'));
    };
    reader.readAsDataURL(file);
  });

  const editCoverInput = document.getElementById('edit-cover-input');
  editCoverInput.addEventListener('change', () => {
    const file = editCoverInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const wrap = document.getElementById('edit-cover-preview-wrap');
      wrap.textContent = '';
      wrap.appendChild(el('img', { src: String(reader.result), alt: 'Cover preview' }));
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('edit-profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const errBox = document.getElementById('edit-profile-error');
    errBox.classList.add('hidden');
    if (!form.reportValidity()) return;

    const fd = new FormData();
    fd.append('fullName', document.getElementById('edit-fullname').value.trim());
    fd.append('username', document.getElementById('edit-username').value.trim());
    fd.append('roleBadge', document.getElementById('edit-role').value.trim());
    fd.append('location', document.getElementById('edit-location').value.trim());
    fd.append('website', document.getElementById('edit-website').value.trim());
    fd.append('bio', document.getElementById('edit-bio').value.trim());
    fd.append('isPrivate', document.getElementById('edit-private').checked ? 'true' : 'false');
    if (editAvatarInput.files?.[0]) fd.append('avatar', editAvatarInput.files[0]);
    if (editCoverInput.files?.[0]) fd.append('coverImage', editCoverInput.files[0]);

    const saveBtn = document.getElementById('edit-profile-save-btn');
    saveBtn.disabled = true;
    try {
      const res = await apiRequest('/api/users/me', { method: 'PUT', body: fd, isFormData: true });
      state.user = res.user;
      updateUserChrome();
      await closeModal(document.getElementById('edit-profile-dialog'));
      showToast('Profile updated!', 'success');
      refreshCurrentView();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      saveBtn.disabled = false;
    }
  });

  // Notifications Popover & Page Actions
  const notifPopover = document.getElementById('notif-popover');
  notifPopover.addEventListener('toggle', (e) => {
    if (e.newState === 'open') loadNotificationsPopover();
  });
  document.getElementById('popover-mark-read-btn').addEventListener('click', markAllNotificationsRead);
  document.getElementById('mark-all-read-page-btn').addEventListener('click', markAllNotificationsRead);
  document.getElementById('view-all-notifs-btn').addEventListener('click', () => {
    if (notifPopover.matches(':popover-open')) notifPopover.hidePopover();
    navigateTo('notifications');
  });

  // Messages Composer & New Chat
  document.getElementById('new-message-btn').addEventListener('click', openNewChatModal);
  document.getElementById('new-chat-search-input').addEventListener('input', (e) => {
    clearTimeout(newChatSearchTimer);
    const val = e.target.value.trim();
    newChatSearchTimer = setTimeout(() => loadNewChatCandidates(val), 220);
  });

  document.getElementById('chat-composer-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireSignedIn('send messages')) return;
    const input = document.getElementById('chat-message-input');
    const text = input.value.trim();
    if (!text) return;
    if (!state.activeConversationId) {
      showToast('Select or start a conversation first.', 'info');
      return;
    }

    try {
      const res = await apiRequest(`/api/messages/conversations/${state.activeConversationId}`, {
        method: 'POST',
        body: { text },
      });
      input.value = '';
      state.activeChatMessages.push(res.message);
      const conv = state.conversations.find((c) => c.id === state.activeConversationId);
      if (conv) {
        conv.lastMessageText = text;
        conv.lastMessageAt = res.message.createdAt;
      }
      const scrollBox = document.getElementById('chat-messages-scroll');
      scrollBox.querySelector('.chat-empty-state')?.remove();
      scrollBox.appendChild(
        el(
          'div',
          { className: 'chat-bubble outgoing' },
          el('span', {}, res.message.text),
          el('span', { className: 'chat-bubble-time' }, formatRelativeTime(res.message.createdAt))
        )
      );
      scrollBox.scrollTop = scrollBox.scrollHeight;
      renderConversationSidebar();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('refresh-suggestions-btn').addEventListener('click', loadSuggestions);
}

async function bootstrap() {
  runSplashIntro();
  applyThemePreference(getThemePreference());
  wireEvents();

  if (getToken()) {
    try {
      const me = await apiRequest('/api/auth/me');
      state.user = me.user;
      state.unreadNotifications = me.unreadNotifications || 0;
    } catch {
      setToken('');
      state.user = null;
    }
  }

  if (state.user) {
    await enterAuthenticatedApp();
  } else {
    showAuthScreen('login');
  }
}

bootstrap();
