/**
 * Iroha / SelenAPI — Physics Easing, WAAPI Caterpillar Sliding Highlight,
 * FLIP List Reordering, View Transitions & Native Top-Layer Helpers.
 */

export function isMotionEnabled() {
  if (typeof window === "undefined") return false;
  if (document.documentElement.dataset.motion === "still") return false;
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
}

/**
 * Underdamped harmonic oscillator step response (0 -> 1 with optional overshoot).
 * @param {number} t Time in seconds
 * @param {number} damping Damping ratio zeta (0..1)
 * @param {number} period Natural period in seconds
 */
export function springStep(t, damping = 0.78, period = 0.3) {
  if (t <= 0) return 0;
  const omega0 = (2 * Math.PI) / period;
  if (damping >= 1) {
    const k = Math.exp(-omega0 * t);
    return 1 - k * (1 + omega0 * t);
  }
  const omegaD = omega0 * Math.sqrt(1 - damping * damping);
  const decay = Math.exp(-damping * omega0 * t);
  return 1 - decay * (Math.cos(omegaD * t) + ((damping * omega0) / omegaD) * Math.sin(omegaD * t));
}

const highlightStateMap = new WeakMap();

function readLivePseudoBox(el) {
  const cs = getComputedStyle(el, "::before");
  const matrix = typeof DOMMatrixReadOnly !== "undefined"
    ? new DOMMatrixReadOnly(cs.transform === "none" ? undefined : cs.transform)
    : { m41: 0, m42: 0 };
  return {
    x: matrix.m41,
    y: matrix.m42,
    width: Number.parseFloat(cs.width) || 0,
    height: Number.parseFloat(cs.height) || 0,
  };
}

/**
 * Moves a container's `::before` highlight box using the signature Iroha
 * asymmetric 17-keyframe WAAPI "caterpillar" spring (leading edge stretches
 * ahead of the trailing edge).
 */
export function moveSlidingHighlight(container, target, { instant = false } = {}) {
  const prev = highlightStateMap.get(container);
  if (
    prev &&
    prev.to.x === target.x &&
    prev.to.y === target.y &&
    prev.to.width === target.width &&
    prev.to.height === target.height
  ) {
    return;
  }

  let from = prev?.to ?? null;
  if (prev?.animation?.playState === "running" && from) {
    from = readLivePseudoBox(container);
  }
  prev?.animation?.cancel();

  container.style.setProperty("--hl-x", `${target.x}px`);
  container.style.setProperty("--hl-y", `${target.y}px`);
  container.style.setProperty("--hl-w", `${target.width}px`);
  container.style.setProperty("--hl-h", `${target.height}px`);
  container.dataset.hl = prev ? "live" : "ready";

  const entry = { to: target, animation: null, tracks: prev?.tracks ?? null };
  highlightStateMap.set(container, entry);

  const canAnimate =
    !instant &&
    from &&
    isMotionEnabled() &&
    typeof DOMMatrixReadOnly !== "undefined" &&
    typeof KeyframeEffect !== "undefined" &&
    "pseudoElement" in KeyframeEffect.prototype &&
    (from.x !== target.x || from.y !== target.y || from.width !== target.width || from.height !== target.height);

  if (!canAnimate) return;

  if (!entry.tracks) {
    const live = readLivePseudoBox(container);
    const close = (a, b) => Math.abs(a - b) < 1.25;
    entry.tracks = {
      x: close(live.x, target.x) || from.x !== target.x,
      y: close(live.y, target.y) || from.y !== target.y,
      width: close(live.width, target.width) || from.width !== target.width,
      height: close(live.height, target.height) || from.height !== target.height,
    };
  }

  const tracks = entry.tracks;
  const horizontal = Math.abs(target.x - from.x) >= Math.abs(target.y - from.y);
  const [posKey, sizeKey, crossPosKey, crossSizeKey] = horizontal
    ? ["x", "width", "y", "height"]
    : ["y", "height", "x", "width"];
  const movingForward = target[posKey] > from[posKey];

  const isPlain = document.documentElement.dataset.appearance === "plain";
  const frames = [];
  for (let i = 0; i <= 16; i++) {
    const t = (i / 16) * 0.46;
    const lead = i === 16 ? 1 : springStep(t, isPlain ? 0.96 : 0.78, 0.3);
    const trail = i === 16 ? 1 : springStep(t, isPlain ? 1.0 : 0.95, 0.42);
    const startEdge = from[posKey] + (target[posKey] - from[posKey]) * (movingForward ? trail : lead);
    const endEdge =
      from[posKey] +
      from[sizeKey] +
      (target[posKey] + target[sizeKey] - from[posKey] - from[sizeKey]) * (movingForward ? lead : trail);

    const frameValues = {
      [posKey]: startEdge,
      [sizeKey]: Math.max(0, endEdge - startEdge),
      [crossPosKey]: from[crossPosKey] + (target[crossPosKey] - from[crossPosKey]) * lead,
      [crossSizeKey]: from[crossSizeKey] + (target[crossSizeKey] - from[crossSizeKey]) * lead,
    };

    const kf = {
      transform: `translate3d(${tracks.x ? frameValues.x : target.x}px, ${tracks.y ? frameValues.y : target.y}px, 0)`,
    };
    if (tracks.width) kf.width = `${frameValues.width}px`;
    if (tracks.height) kf.height = `${frameValues.height}px`;
    frames.push(kf);
  }

  entry.animation = container.animate(frames, {
    duration: 460,
    pseudoElement: "::before",
  });
}

/**
 * Binds automatic sliding highlight tracking to a container (e.g., .ic-horizon,
 * .ic-seg, .ic-facet-body). Returns { sync(instant?), destroy() }.
 */
export function attachSlidingHighlight(container, itemSelector, isActive) {
  if (!container) return { sync() {}, destroy() {} };

  const measure = (instant = false) => {
    const items = container.querySelectorAll(itemSelector);
    let active = null;
    for (const el of items) {
      if (isActive(el)) {
        active = el;
        break;
      }
    }
    if (!active) {
      delete container.dataset.hl;
      return;
    }
    const cRect = container.getBoundingClientRect();
    const aRect = active.getBoundingClientRect();
    if (!aRect.width && !aRect.height) return;
    moveSlidingHighlight(
      container,
      {
        x: Math.round((aRect.left - cRect.left - container.clientLeft + container.scrollLeft) * 10) / 10,
        y: Math.round((aRect.top - cRect.top - container.clientTop + container.scrollTop) * 10) / 10,
        width: Math.round(aRect.width * 10) / 10,
        height: Math.round(aRect.height * 10) / 10,
      },
      { instant }
    );
  };

  const ro = new ResizeObserver(() => measure(true));
  ro.observe(container);
  const initRaf = requestAnimationFrame(() => measure(true));

  return {
    sync: (instant = false) => measure(instant),
    destroy: () => {
      cancelAnimationFrame(initRaf);
      ro.disconnect();
      highlightStateMap.get(container)?.animation?.cancel();
      highlightStateMap.delete(container);
    },
  };
}

/**
 * Captures bounding positions of `[data-flip]` children for FLIP animations.
 */
export function captureFlip(container) {
  if (!container) return null;
  const cRect = container.getBoundingClientRect();
  const items = new Map();
  container.querySelectorAll("[data-flip]").forEach((el) => {
    const key = el.dataset.flip;
    if (!key) return;
    const r = el.getBoundingClientRect();
    if (r.width || r.height) {
      items.set(key, { left: r.left - cRect.left, top: r.top - cRect.top });
    }
  });
  return { container, items };
}

/**
 * Plays FLIP translate transitions from a previous `captureFlip` snapshot.
 */
export function playFlip(snapshot, duration = 420) {
  if (!snapshot || !isMotionEnabled()) return;
  const { container, items } = snapshot;
  const cRect = container.getBoundingClientRect();
  container.querySelectorAll("[data-flip]").forEach((el) => {
    const prev = items.get(el.dataset.flip);
    if (!prev) return;
    const r = el.getBoundingClientRect();
    const dx = prev.left - (r.left - cRect.left);
    const dy = prev.top - (r.top - cRect.top);
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    el.animate(
      [
        { transform: `translate3d(${dx}px, ${dy}px, 0)` },
        { transform: "translate3d(0, 0, 0)" },
      ],
      {
        duration,
        easing: "cubic-bezier(0.25, 0.8, 0.3, 1)",
      }
    );
  });
}

/**
 * Smoothly interpolates a numeric value with cubic ease-out, respecting still mode.
 */
export function tweenValue({ from = 0, to = 1, duration = 520, onUpdate, onComplete }) {
  if (!isMotionEnabled() || duration <= 0 || from === to) {
    onUpdate?.(to);
    onComplete?.();
    return () => {};
  }
  let rafId = 0;
  const start = performance.now();
  const tick = (now) => {
    const p = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    onUpdate?.(from + (to - from) * eased);
    if (p < 1) {
      rafId = requestAnimationFrame(tick);
    } else {
      onComplete?.();
    }
  };
  rafId = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(rafId);
}

/**
 * Executes a DOM state update wrapped in `document.startViewTransition` when
 * supported & motion is enabled, routing focus afterward per accessibility standards.
 */
export function navigateWithViewTransition(updateFn, { focusTarget = null, morphShell = null } = {}) {
  const applyFocus = () => {
    if (!focusTarget) return;
    const el = typeof focusTarget === "string" ? document.querySelector(focusTarget) : focusTarget;
    if (el && typeof el.focus === "function") el.focus({ preventScroll: true });
  };

  if (!document.startViewTransition || !isMotionEnabled()) {
    updateFn();
    applyFocus();
    return Promise.resolve();
  }

  if (morphShell) morphShell.setAttribute("data-morphing", "");
  const vt = document.startViewTransition(() => updateFn());
  return vt.finished.finally(() => {
    if (morphShell) morphShell.removeAttribute("data-morphing");
    applyFocus();
  });
}

let cachedSupportsDisplayTransition;
function canTransitionDisplay() {
  if (cachedSupportsDisplayTransition !== undefined) return cachedSupportsDisplayTransition;
  if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = "none";
  cachedSupportsDisplayTransition = getComputedStyle(probe).display === "block";
  probe.remove();
  return cachedSupportsDisplayTransition;
}

/**
 * Gracefully animates exit for native `<dialog>` or `[popover]` elements
 * across engines lacking `overlay` / discrete `display` exit transitions.
 */
export async function closeTopLayer(el) {
  if (!el) return;
  const nativeTopLayerExit =
    window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay();

  if (!nativeTopLayerExit) {
    el.setAttribute("data-closing", "");
    const animations = el.getAnimations?.({ subtree: true }) ?? [];
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 400)),
      ]);
    }
    if (!el.hasAttribute("data-closing")) return;
    el.removeAttribute("data-closing");
  }

  if (typeof el.close === "function" && el.open) {
    el.close();
  } else if (typeof el.hidePopover === "function") {
    try { el.hidePopover(); } catch {}
  }
}

/**
 * Adds light-dismiss (`closedby="any"`) pointerdown/pointerup fallback and
 * animated `cancel` handling for native `<dialog>` elements.
 */
export function bindDialogLightDismiss(dialog) {
  if (!dialog) return () => {};
  const onCancel = (e) => {
    e.preventDefault();
    closeTopLayer(dialog);
  };
  dialog.addEventListener("cancel", onCancel);

  let cleanupOutside = () => {};
  if (!("closedBy" in HTMLDialogElement.prototype) && dialog.getAttribute("closedby") === "any") {
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e) => { pressedOutside = isOutside(e); };
    const onUp = (e) => {
      if (pressedOutside && isOutside(e)) closeTopLayer(dialog);
      pressedOutside = false;
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    cleanupOutside = () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }

  return () => {
    dialog.removeEventListener("cancel", onCancel);
    cleanupOutside();
  };
}
