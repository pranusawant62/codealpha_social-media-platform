/**
 * Safe DOM element builder. Never uses innerHTML on untrusted data.
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs || {})) {
    if (val === undefined || val === null || val === false) continue;
    if (key === 'className') {
      node.className = val;
    } else if (key === 'dataset' && typeof val === 'object') {
      for (const [dk, dv] of Object.entries(val)) {
        if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
      }
    } else if (key.startsWith('on') && typeof val === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (val === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(val));
    }
  }

  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue;
    if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
  return node;
}

export function svgIcon(paths, viewBox = '0 0 24 24', fill = 'none') {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', fill);
  svg.setAttribute('aria-hidden', 'true');
  if (fill === 'none') {
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
  }
  for (const item of paths) {
    const child = document.createElementNS(svgNS, item.tag);
    for (const [k, v] of Object.entries(item.attrs)) {
      child.setAttribute(k, String(v));
    }
    svg.appendChild(child);
  }
  return svg;
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function formatRelativeTime(isoDate) {
  const date = new Date(isoDate);
  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 45) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  if (abs < 604800) return rtf.format(Math.round(diffSec / 86400), 'day');
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function animateCount(node, targetValue) {
  if (!node) return;
  const start = parseInt(node.textContent, 10) || 0;
  const end = Math.max(0, Number(targetValue) || 0);
  if (start === end || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    node.textContent = String(end);
    return;
  }
  const duration = 260;
  const startTime = performance.now();
  function frame(now) {
    const progress = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    node.textContent = String(Math.round(start + (end - start) * eased));
    if (progress < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

export function renderCaptionWithHashtags(container, caption, onHashtagClick) {
  container.textContent = '';
  if (!caption) return;
  const parts = caption.split(/(#[a-zA-Z0-9_]{2,32})/g);
  for (const part of parts) {
    if (/^#[a-zA-Z0-9_]{2,32}$/.test(part)) {
      const tag = part.slice(1).toLowerCase();
      const btn = el(
        'button',
        {
          type: 'button',
          className: 'inline-hashtag-btn',
          onClick: () => onHashtagClick(tag),
        },
        part
      );
      container.appendChild(btn);
    } else if (part) {
      container.appendChild(document.createTextNode(part));
    }
  }
}

/* ==========================================================================
   Native <dialog> Top-Layer Exit Fallback + Light-Dismiss Fallback
   ========================================================================== */
let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
}

export function openModal(dialog) {
  if (!dialog) return;
  dialog.removeAttribute('data-closing');
  dialog.returnValue = '';
  if (!dialog.open) {
    dialog.showModal();
  }
}

export async function closeModal(dialog, returnValue = '') {
  if (!dialog || !dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 400)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  dialog.close(returnValue);
}

export function initDialogInfrastructure() {
  const dialogs = document.querySelectorAll('dialog');

  // Wire close buttons & returnValue reset
  dialogs.forEach((dialog) => {
    dialog.addEventListener('cancel', (event) => {
      if (!supportsTopLayerExit()) {
        event.preventDefault();
        closeModal(dialog, '');
      }
    });

    dialog.addEventListener('close', () => {
      dialog.removeAttribute('data-closing');
      // Defer reset slightly if another listener reads returnValue synchronously
      queueMicrotask(() => {
        if (!dialog.open) dialog.returnValue = '';
      });
    });
  });

  // Fallback light-dismiss for browsers lacking <dialog closedby="any">
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog)) {
          closeModal(dialog, '');
        }
      });
    });
  }

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.closeDialog);
      closeModal(target, '');
    });
  });
}

/* ==========================================================================
   Accessible :user-invalid Sync + Live-Region Announcer
   ========================================================================== */
export function initAccessibleValidation() {
  const announcer = document.getElementById('a11y-announcer');
  let announceTimer;
  let announcedField;

  const linkError = (input, shown) => {
    const errorId = input.dataset?.error;
    if (!errorId) return;
    const ids = (input.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) input.setAttribute('aria-describedby', ids.join(' '));
    else input.removeAttribute('aria-describedby');
  };

  const announceError = (input) => {
    if (!announcer) return;
    const error = document.getElementById(input.dataset?.error);
    if (!error) return;
    const labelText = input.labels?.[0]?.textContent?.replace(/\*/g, '').trim() || '';
    clearTimeout(announceTimer);
    announcer.textContent = '';
    announcedField = input;
    announceTimer = setTimeout(() => {
      announcer.textContent = `${labelText ? `${labelText}: ` : ''}${error.textContent.trim()}`;
    }, 350);
  };

  const flagged = new WeakSet();
  const announced = new WeakSet();
  const supportsUserInvalid = CSS.supports('selector(:user-invalid)');

  const syncAria = (node, announce = false) => {
    if (!node?.matches?.('input, select, textarea')) return;
    const invalid = supportsUserInvalid
      ? node.matches(':user-invalid')
      : node.classList.contains('user-invalid-fallback');

    if (invalid) {
      if (announce && !announced.has(node)) {
        announceError(node);
        announced.add(node);
      }
      node.setAttribute('aria-invalid', 'true');
      linkError(node, true);
      flagged.add(node);
    } else if (flagged.has(node) || node.getAttribute('aria-invalid') !== 'true') {
      node.setAttribute('aria-invalid', 'false');
      linkError(node, false);
      flagged.delete(node);
      announced.delete(node);
      if (announcedField === node && announcer) {
        clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  document.querySelectorAll('input, select, textarea').forEach((n) => syncAria(n));

  if (!supportsUserInvalid) {
    const dirtyState = new WeakMap();
    const updateFallback = (input) => {
      const isValid = input.validity.valid;
      input.classList.toggle('user-invalid-fallback', !isValid);
      input.classList.toggle('user-valid-fallback', isValid);
      syncAria(input, !isValid);
    };
    document.addEventListener('blur', (e) => {
      const input = e.target;
      if (!input.checkValidity) return;
      const st = dirtyState.get(input) || { hasInteracted: false, hasBlurred: false };
      st.hasBlurred = true;
      dirtyState.set(input, st);
      if (st.hasInteracted) updateFallback(input);
    }, true);
    document.addEventListener('input', (e) => {
      const input = e.target;
      if (!input.checkValidity) return;
      const st = dirtyState.get(input) || { hasInteracted: false, hasBlurred: false };
      st.hasInteracted = true;
      dirtyState.set(input, st);
      if (st.hasBlurred) updateFallback(input);
    });
    document.addEventListener('invalid', (e) => {
      if (!e.target.checkValidity) return;
      dirtyState.set(e.target, { hasInteracted: true, hasBlurred: true });
      updateFallback(e.target);
    }, true);
  } else {
    document.addEventListener('blur', (e) => syncAria(e.target, true), true);
    document.addEventListener('input', (e) => {
      if (e.target.hasAttribute?.('aria-invalid')) syncAria(e.target);
    });
    document.addEventListener('invalid', (e) => {
      announced.add(e.target);
      syncAria(e.target);
    }, true);
  }

  document.addEventListener('reset', (e) => {
    setTimeout(() => {
      if (!e.target?.elements) return;
      for (const control of e.target.elements) {
        control.classList?.remove('user-invalid-fallback', 'user-valid-fallback');
        syncAria(control);
      }
    });
  }, true);
}
