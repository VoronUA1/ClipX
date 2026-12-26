const BASE_RX = 2.6;
const BASE_RY = -6.8;
const MAX_DELTA_RX = 5.2;
const MAX_DELTA_RY = 7.2;
const SHADOW_BASE_X = 18;
const SHADOW_BASE_Y = 22;
const SHADOW_FACTOR_X = -2.4;
const SHADOW_FACTOR_Y = 2.1;
const DAMPING = 0.14;
const EPSILON = 0.02;

const REVEAL_DURATION_MS = 450;
const REVEAL_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

interface RevealState {
  activeId: string;
  anim: Animation | null;
}

function getInitialPreviewTheme(images: HTMLImageElement[]): string {
  const validIds = new Set(
    images.map((img) => img.dataset.themeId ?? '').filter(Boolean),
  );
  const initialHint = document.documentElement.dataset.previewInit ?? document.documentElement.dataset.theme;
  if (initialHint && validIds.has(initialHint)) {
    return initialHint;
  }
  return images[0]?.dataset.themeId ?? 'light';
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function parseOriginPx(raw: string): [number, number, number] {
  const parts = raw.trim().split(/\s+/);
  const ox = parseFloat(parts[0] || '0');
  const oy = parseFloat(parts[1] || '0');
  const oz = parseFloat(parts[2] || '0');
  return [
    Number.isFinite(ox) ? ox : 0,
    Number.isFinite(oy) ? oy : 0,
    Number.isFinite(oz) ? oz : 0,
  ];
}

function getLayoutDocPos(el: HTMLElement): { x: number; y: number } {
  let x = 0;
  let y = 0;
  let cur: HTMLElement | null = el;
  while (cur) {
    x += cur.offsetLeft;
    y += cur.offsetTop;
    const parent = cur.offsetParent as HTMLElement | null;
    if (!parent) break;
    x += parent.clientLeft - parent.scrollLeft;
    y += parent.clientTop - parent.scrollTop;
    cur = parent;
  }
  return { x, y };
}

function invert3x3Homography(
  m: DOMMatrix,
): { r0: [number, number, number]; r1: [number, number, number]; r2: [number, number, number] } | null {
  const h00 = m.m11;
  const h01 = m.m21;
  const h02 = m.m41;
  const h10 = m.m12;
  const h11 = m.m22;
  const h12 = m.m42;
  const h20 = m.m14;
  const h21 = m.m24;
  const h22 = m.m44;

  const c00 = h11 * h22 - h12 * h21;
  const c01 = -(h10 * h22 - h12 * h20);
  const c02 = h10 * h21 - h11 * h20;
  const det = h00 * c00 + h01 * c01 + h02 * c02;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-8) return null;

  const c10 = -(h01 * h22 - h02 * h21);
  const c11 = h00 * h22 - h02 * h20;
  const c12 = -(h00 * h21 - h01 * h20);
  const c20 = h01 * h12 - h02 * h11;
  const c21 = -(h00 * h12 - h02 * h10);
  const c22 = h00 * h11 - h01 * h10;
  const inv = 1 / det;

  return {
    r0: [c00 * inv, c10 * inv, c20 * inv],
    r1: [c01 * inv, c11 * inv, c21 * inv],
    r2: [c02 * inv, c12 * inv, c22 * inv],
  };
}

/**
 * Projects a viewport pointer position (clientX, clientY) back through the exact CSS 3D
 * perspective/transform chain onto the local z=0 plane of `layers`.
 */
function clientPointToLocal(
  layers: HTMLElement,
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  const w = layers.offsetWidth;
  const h = layers.offsetHeight;
  if (w < 1 || h < 1) return null;

  const stopAt = layers.closest('main') ?? document.body;
  const chain: HTMLElement[] = [];
  let cur: HTMLElement | null = layers;
  while (cur && cur !== stopAt) {
    chain.unshift(cur);
    cur = cur.parentElement;
  }

  let startIdx = chain.length - 1;
  for (let i = 0; i < chain.length; i += 1) {
    const cs = window.getComputedStyle(chain[i]);
    if (cs.perspective !== 'none' || cs.transform !== 'none') {
      startIdx = i;
      break;
    }
  }

  const topEl = chain[startIdx];
  const topCs = window.getComputedStyle(topEl);
  let topX: number;
  let topY: number;
  if (topCs.transform === 'none') {
    const rect = topEl.getBoundingClientRect();
    topX = rect.left;
    topY = rect.top;
  } else {
    const docPos = getLayoutDocPos(topEl);
    topX = docPos.x - window.scrollX;
    topY = docPos.y - window.scrollY;
  }

  let mat = new DOMMatrix().translate(topX, topY);
  for (let i = startIdx; i < chain.length; i += 1) {
    const el = chain[i];
    if (i > startIdx) {
      const parent = chain[i - 1];
      if (el.offsetParent === parent) {
        mat = mat.translate(
          el.offsetLeft + parent.clientLeft - parent.scrollLeft,
          el.offsetTop + parent.clientTop - parent.scrollTop,
        );
      } else {
        const ep = getLayoutDocPos(el);
        const pp = getLayoutDocPos(parent);
        mat = mat.translate(ep.x - pp.x, ep.y - pp.y);
      }
    }

    const cs = window.getComputedStyle(el);
    if (cs.transform !== 'none') {
      const [ox, oy, oz] = parseOriginPx(cs.transformOrigin);
      mat = mat
        .translate(ox, oy, oz)
        .multiply(new DOMMatrix(cs.transform))
        .translate(-ox, -oy, -oz);
    }

    if (i < chain.length - 1 && cs.perspective !== 'none') {
      const pDist = parseFloat(cs.perspective);
      if (Number.isFinite(pDist) && pDist > 0) {
        const [px, py] = parseOriginPx(cs.perspectiveOrigin);
        const pMat = new DOMMatrix();
        pMat.m34 = -1 / pDist;
        mat = mat.translate(px, py).multiply(pMat).translate(-px, -py);
      }
    }
  }

  const inv = invert3x3Homography(mat);
  if (!inv) return null;

  const pw = inv.r2[0] * clientX + inv.r2[1] * clientY + inv.r2[2];
  if (!Number.isFinite(pw) || Math.abs(pw) < 1e-6) return null;

  const lx = (inv.r0[0] * clientX + inv.r0[1] * clientY + inv.r0[2]) / pw;
  const ly = (inv.r1[0] * clientX + inv.r1[1] * clientY + inv.r1[2]) / pw;
  if (!Number.isFinite(lx) || !Number.isFinite(ly)) return null;

  return {
    x: Math.max(0, Math.min(w, lx)),
    y: Math.max(0, Math.min(h, ly)),
  };
}

function updateAccessibleLabel(
  layers: HTMLElement,
  images: HTMLImageElement[],
  activeIndex: number,
): void {
  const current = images[activeIndex];
  const next = images[(activeIndex + 1) % images.length];
  const currentLabel = current?.dataset.themeLabel ?? current?.dataset.themeId ?? '';
  const nextLabel = next?.dataset.themeLabel ?? next?.dataset.themeId ?? '';
  if (currentLabel && nextLabel) {
    layers.setAttribute(
      'aria-label',
      `Switch ClipX preview theme (current: ${currentLabel}, next: ${nextLabel})`,
    );
  }
}

function setActivePreview(
  showcase: HTMLElement,
  layers: HTMLElement,
  images: HTMLImageElement[],
  themeId: string,
  state: RevealState,
  options?: { clientPoint?: { x: number; y: number } | null; animate?: boolean },
): void {
  const nextIndex = images.findIndex((img) => img.dataset.themeId === themeId);
  if (nextIndex < 0) return;

  const nextImg = images[nextIndex];
  const prevId = state.activeId || showcase.dataset.previewTheme || '';
  if (options?.animate && prevId === themeId) return;

  showcase.dataset.previewTheme = themeId;
  updateAccessibleLabel(layers, images, nextIndex);

  const commitInstant = (): void => {
    if (state.anim) {
      state.anim.cancel();
      state.anim = null;
    }
    for (const img of images) {
      const isMatch = img === nextImg;
      img.style.clipPath = '';
      img.dataset.layer = isMatch ? 'over' : '';
      img.dataset.active = isMatch ? 'true' : 'false';
      if (isMatch) img.removeAttribute('aria-hidden');
      else img.setAttribute('aria-hidden', 'true');
    }
    state.activeId = themeId;
    window.dispatchEvent(new CustomEvent('clipx:preview-transform'));
  };

  if (!options?.animate || !prevId || prefersReducedMotion() || typeof nextImg.animate !== 'function') {
    commitInstant();
    return;
  }

  const prevImg = images.find((img) => img.dataset.themeId === prevId);
  if (!prevImg || prevImg === nextImg) {
    commitInstant();
    return;
  }

  // Cancel any in-flight reveal cleanly while keeping the previously active image underneath
  // so rapid clicks stay continuous without overlapping animations or flashes.
  if (state.anim) {
    state.anim.cancel();
    state.anim = null;
  }

  for (const img of images) {
    img.style.clipPath = '';
    if (img === prevImg) {
      img.dataset.layer = 'under';
      img.dataset.active = 'false';
      img.setAttribute('aria-hidden', 'true');
    } else if (img === nextImg) {
      img.dataset.layer = 'over';
      img.dataset.active = 'true';
      img.removeAttribute('aria-hidden');
    } else {
      img.dataset.layer = '';
      img.dataset.active = 'false';
      img.setAttribute('aria-hidden', 'true');
    }
  }

  const w = layers.offsetWidth || layers.getBoundingClientRect().width;
  const h = layers.offsetHeight || layers.getBoundingClientRect().height;
  let ox = w * 0.5;
  let oy = h * 0.5;

  if (options.clientPoint) {
    const local = clientPointToLocal(layers, options.clientPoint.x, options.clientPoint.y);
    if (local) {
      ox = local.x;
      oy = local.y;
    } else {
      const rect = layers.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        ox = Math.max(0, Math.min(w, ((options.clientPoint.x - rect.left) / rect.width) * w));
        oy = Math.max(0, Math.min(h, ((options.clientPoint.y - rect.top) / rect.height) * h));
      }
    }
  }

  const maxR = Math.ceil(Math.hypot(Math.max(ox, w - ox), Math.max(oy, h - oy))) + 2;
  const origin = `${ox.toFixed(1)}px ${oy.toFixed(1)}px`;
  const anim = nextImg.animate(
    [
      { clipPath: `circle(0px at ${origin})` },
      { clipPath: `circle(${maxR}px at ${origin})` },
    ],
    {
      duration: REVEAL_DURATION_MS,
      easing: REVEAL_EASING,
      fill: 'forwards',
    },
  );

  state.activeId = themeId;
  state.anim = anim;
  window.dispatchEvent(new CustomEvent('clipx:preview-transform'));

  anim.onfinish = () => {
    if (state.anim !== anim) return;
    commitInstant();
  };
}

function decodeIdleImages(images: HTMLImageElement[]): void {
  const decodeRest = (): void => {
    for (const img of images) {
      if (typeof img.decode === 'function') {
        img.decode().catch(() => {
          // Ignore decode rejections for aborted loads.
        });
      }
    }
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(decodeRest, { timeout: 1500 });
  } else {
    window.setTimeout(decodeRest, 300);
  }
}

function setupThemeShowcase(showcase: HTMLElement): void {
  const layers = showcase.querySelector<HTMLElement>('[data-preview-layers]');
  const images = Array.from(showcase.querySelectorAll<HTMLImageElement>('.preview-img[data-theme-id]'));
  if (!layers || images.length === 0) return;

  // Match the website theme strictly on initial load; remain independent afterward.
  const initialTheme = getInitialPreviewTheme(images);
  const state: RevealState = { activeId: '', anim: null };
  setActivePreview(showcase, layers, images, initialTheme, state, { animate: false });
  decodeIdleImages(images);

  const cycleTheme = (clientPoint: { x: number; y: number } | null): void => {
    const currentIndex = images.findIndex((img) => img.dataset.themeId === state.activeId);
    const nextIndex = (currentIndex + 1) % images.length;
    const nextId = images[nextIndex]?.dataset.themeId;
    if (nextId) {
      setActivePreview(showcase, layers, images, nextId, state, { clientPoint, animate: true });
    }
  };

  layers.addEventListener('click', (event) => {
    const hasCoords = event.detail > 0;
    cycleTheme(hasCoords ? { x: event.clientX, y: event.clientY } : null);
  });

  layers.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      cycleTheme(null);
    }
  });
}

function setup3DPreviewTilt(showcase: HTMLElement): void {
  const stage = showcase.querySelector<HTMLElement>('[data-preview-stage]');
  const tilt = showcase.querySelector<HTMLElement>('[data-preview-tilt]');
  if (!stage || !tilt) return;

  const isTouchOnly =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches &&
    !window.matchMedia('(any-pointer: fine)').matches;
  const smallScreenMq =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 600px)')
      : null;
  const reducedMotionMq =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  let currentRx = BASE_RX;
  let currentRy = BASE_RY;
  let targetRx = BASE_RX;
  let targetRy = BASE_RY;
  let rafId: number | null = null;

  const applyTransform = (rx: number, ry: number): void => {
    const sx = SHADOW_BASE_X + (ry - BASE_RY) * SHADOW_FACTOR_X;
    const sy = SHADOW_BASE_Y + (rx - BASE_RX) * SHADOW_FACTOR_Y;
    tilt.style.setProperty('--rx', `${rx.toFixed(3)}deg`);
    tilt.style.setProperty('--ry', `${ry.toFixed(3)}deg`);
    tilt.style.setProperty('--shadow-x', `${sx.toFixed(2)}px`);
    tilt.style.setProperty('--shadow-y', `${sy.toFixed(2)}px`);
    window.dispatchEvent(new CustomEvent('clipx:preview-transform'));
  };

  const resetImmediate = (): void => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    currentRx = BASE_RX;
    currentRy = BASE_RY;
    targetRx = BASE_RX;
    targetRy = BASE_RY;
    tilt.style.removeProperty('--rx');
    tilt.style.removeProperty('--ry');
    tilt.style.removeProperty('--shadow-x');
    tilt.style.removeProperty('--shadow-y');
    window.dispatchEvent(new CustomEvent('clipx:preview-transform'));
  };

  const step = (): void => {
    const dRx = targetRx - currentRx;
    const dRy = targetRy - currentRy;

    if (Math.abs(dRx) <= EPSILON && Math.abs(dRy) <= EPSILON) {
      currentRx = targetRx;
      currentRy = targetRy;
      applyTransform(currentRx, currentRy);
      rafId = null;
      return;
    }

    currentRx += dRx * DAMPING;
    currentRy += dRy * DAMPING;
    applyTransform(currentRx, currentRy);
    rafId = window.requestAnimationFrame(step);
  };

  const startLoop = (): void => {
    if (rafId === null) {
      rafId = window.requestAnimationFrame(step);
    }
  };

  if (isTouchOnly || smallScreenMq?.matches || reducedMotionMq?.matches) {
    return;
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch' || smallScreenMq?.matches || reducedMotionMq?.matches) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));

    targetRx = BASE_RX - ny * MAX_DELTA_RX;
    targetRy = BASE_RY + nx * MAX_DELTA_RY;
    startLoop();
  };

  const onPointerLeave = (): void => {
    if (reducedMotionMq?.matches) return;
    targetRx = BASE_RX;
    targetRy = BASE_RY;
    startLoop();
  };

  stage.addEventListener('pointermove', onPointerMove, { passive: true });
  stage.addEventListener('pointerleave', onPointerLeave, { passive: true });

  smallScreenMq?.addEventListener('change', (event) => {
    if (event.matches) {
      resetImmediate();
    }
  });

  reducedMotionMq?.addEventListener('change', (event) => {
    if (event.matches) {
      resetImmediate();
    }
  });
}

function setupPreviewTooltip(showcase: HTMLElement): void {
  const layers = showcase.querySelector<HTMLElement>('[data-preview-layers]');
  const tooltip = showcase.querySelector<HTMLElement>('[data-preview-tooltip]');
  if (!layers || !tooltip) return;

  const TOOLTIP_DELAY_MS = 400;
  let showTimer: number | null = null;
  let isPointerInside = false;
  let isFocusVisible = false;

  const clearTimer = (): void => {
    if (showTimer !== null) {
      window.clearTimeout(showTimer);
      showTimer = null;
    }
  };

  const setVisible = (visible: boolean): void => {
    tooltip.dataset.visible = visible ? 'true' : 'false';
  };

  const scheduleShow = (): void => {
    if (tooltip.dataset.visible === 'true' || showTimer !== null) return;
    showTimer = window.setTimeout(() => {
      showTimer = null;
      if (isPointerInside || isFocusVisible) {
        setVisible(true);
      }
    }, TOOLTIP_DELAY_MS);
  };

  const hideIfIdle = (): void => {
    if (!isPointerInside && !isFocusVisible) {
      clearTimer();
      setVisible(false);
    }
  };

  layers.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return;
    isPointerInside = true;
    scheduleShow();
  });

  layers.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'touch') return;
    isPointerInside = false;
    hideIfIdle();
  });

  layers.addEventListener('focus', () => {
    isFocusVisible = layers.matches(':focus-visible');
    if (isFocusVisible) {
      scheduleShow();
    }
  });

  layers.addEventListener('blur', () => {
    isFocusVisible = false;
    hideIfIdle();
  });

  layers.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      isPointerInside = false;
      isFocusVisible = false;
      clearTimer();
      setVisible(false);
    }
  });
}

function initPreviewShowcase(): void {
  const showcase = document.querySelector<HTMLElement>('[data-preview-showcase]');
  if (!showcase) return;
  setupThemeShowcase(showcase);
  setupPreviewTooltip(showcase);
  setup3DPreviewTilt(showcase);
}

initPreviewShowcase();
