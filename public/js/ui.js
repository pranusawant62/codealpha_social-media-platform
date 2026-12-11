import { el, openModal } from './utils.js';

export function showToast(message, type = 'info') {
  const prefsToggle = document.getElementById('pref-notif-sound');
  if (prefsToggle && !prefsToggle.checked && type !== 'error') {
    return;
  }
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = el(
    'div',
    { className: `toast is-${type}` },
    el('span', { className: 'toast-dot', 'aria-hidden': 'true' }),
    el('span', {}, message)
  );
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    setTimeout(() => toast.remove(), 220);
  }, 3200);
}

export function confirmDialog({
  title = 'Confirm Action',
  message = 'Are you sure you want to continue?',
  confirmText = 'Confirm',
  danger = true,
} = {}) {
  const dialog = document.getElementById('confirm-dialog');
  const titleEl = document.getElementById('confirm-dialog-title');
  const msgEl = document.getElementById('confirm-dialog-message');
  const acceptBtn = document.getElementById('confirm-dialog-accept');

  titleEl.textContent = title;
  msgEl.textContent = message;
  acceptBtn.textContent = confirmText;
  acceptBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;

  return new Promise((resolve) => {
    const onClose = () => {
      const confirmed = dialog.returnValue === 'confirm';
      dialog.returnValue = '';
      dialog.removeEventListener('close', onClose);
      resolve(confirmed);
    };
    dialog.addEventListener('close', onClose);
    openModal(dialog);
  });
}

export function getInitials(name = 'User') {
  const parts = String(name).trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return String(name).slice(0, 2).toUpperCase() || 'U';
}

export function createAvatar(user, sizeClass = 'avatar-md') {
  const wrap = el('div', { className: `avatar ${sizeClass}` });
  if (user?.avatar) {
    const img = el('img', {
      src: user.avatar,
      alt: `${user.fullName || user.username || 'User'} avatar`,
      loading: 'lazy',
    });
    img.addEventListener('error', () => {
      img.remove();
      wrap.textContent = getInitials(user?.fullName || user?.username);
    });
    wrap.appendChild(img);
  } else {
    wrap.textContent = getInitials(user?.fullName || user?.username);
  }
  return wrap;
}

export function createVerifiedBadge() {
  const svgNS = 'http://www.w3.org/2000/svg';
  const wrap = el('span', { className: 'verified-badge', 'aria-label': 'Verified creator' });
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML =
    '<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"/><path d="m9 12 2 2 4-4"/>';
  wrap.appendChild(svg);
  return wrap;
}

export function createSkeletonFeed(count = 3) {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i += 1) {
    frag.appendChild(
      el(
        'article',
        { className: 'card skeleton-card', 'aria-hidden': 'true' },
        el(
          'div',
          { className: 'skeleton-row' },
          el('div', { className: 'skeleton-circle' }),
          el(
            'div',
            { style: 'flex:1; display:flex; flex-direction:column; gap:8px;' },
            el('div', { className: 'skeleton-line w-40' }),
            el('div', { className: 'skeleton-line w-65' })
          )
        ),
        el('div', { className: 'skeleton-line w-90' }),
        el('div', { className: 'skeleton-line w-65' }),
        el('div', { className: 'skeleton-rect' })
      )
    );
  }
  return frag;
}

export function createEmptyState({ title, description, ctaText = '', onCta = null }) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const art = document.createElementNS(svgNS, 'svg');
  art.setAttribute('viewBox', '0 0 160 130');
  art.setAttribute('class', 'empty-state-art');
  art.setAttribute('aria-hidden', 'true');
  art.innerHTML = `
    <rect x="20" y="20" width="120" height="90" rx="20" fill="#F1EEEA"/>
    <circle cx="52" cy="54" r="14" fill="#D8A6A0"/>
    <rect x="76" y="44" width="46" height="10" rx="5" fill="#A77C85"/>
    <rect x="76" y="60" width="32" height="8" rx="4" fill="#D8A6A0"/>
    <rect x="38" y="82" width="84" height="12" rx="6" fill="#FFFFFF"/>
    <circle cx="132" cy="24" r="10" fill="#738777"/>
  `;

  const card = el(
    'div',
    { className: 'card empty-state-card' },
    art,
    el('h2', {}, title),
    el('p', { className: 'muted-text' }, description)
  );

  if (ctaText && typeof onCta === 'function') {
    card.appendChild(
      el('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: onCta }, ctaText)
    );
  }
  return card;
}
