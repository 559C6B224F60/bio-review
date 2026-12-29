/**
 * Iroha / SelenAPI — Unified Observatory Bridge for Study Review Subpages
 * Mounts WebGL2 Moonlit Torn-Dome (iroha/indigo) or 2D ASCII Stars+Moon (plain),
 * injects a compact Observatory Dock + native [popover] menu, harmonizes each
 * site's existing theme controls, couples mastery ratio to lunar phase, attaches
 * 17-keyframe WAAPI caterpillar sliding highlights, and wires dialog light-dismiss.
 */

import {
  attachSlidingHighlight,
  mountMoonlitDomeStage,
  defaultStageRegistry,
  mountAsciiStars,
  mountAsciiMoon,
  renderMoonGlyphSVG,
  updateMoonGlyph,
  bindDialogLightDismiss,
} from "./engines/index.js";

const STORAGE_APPEARANCE = "iroha:shift:v1";
const STORAGE_LAST_DARK = "iroha:last-dark:v1";
const STORAGE_MOTION = "iroha:ambient:v1";

const PRESETS = ["iroha", "indigo", "plain", "paper"];
const DARK_PRESETS = ["iroha", "indigo", "plain"];

const PRESET_SHORT = {
  iroha: "Iroha",
  indigo: "Indigo",
  plain: "Plain",
  paper: "纸感",
};

const THEME_META = {
  iroha: "#06070b",
  indigo: "#141a3b",
  plain: "#0f1115",
  paper: "#faf8f3",
};

const root = document.documentElement;
const site = root.dataset.site || "unknown";
const isBioStyle = site === "biochem" || site === "cellbio" || site === "exam" || site === "guide";

const readLS = (k, fallback = "") => {
  try { return localStorage.getItem(k) || fallback; } catch { return fallback; }
};
const writeLS = (k, v) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {}
};

let appearance = readLS(STORAGE_APPEARANCE, "iroha");
if (!PRESETS.includes(appearance)) appearance = "iroha";
let lastDark = readLS(STORAGE_LAST_DARK, "iroha");
if (!DARK_PRESETS.includes(lastDark)) lastDark = "iroha";
let motion = readLS(STORAGE_MOTION, "ambient") === "still" ? "still" : "ambient";
let lightVariant = isBioStyle ? "paper" : "light";

let stageCanvas = null;
let stageInstance = null;
let starsCanvas = null;
let starsInstance = null;
let moonWrap = null;
let moonCanvas = null;
let moonInstance = null;
let relightTimer = 0;
let dockMoonSvg = null;

function readMasteryLit() {
  try {
    const parse = (k) => {
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : null;
    };
    if (site === "mayuan") {
      const d = parse("mayuan.kp.v1");
      const done = d?.done ? Object.keys(d.done).length : 0;
      if (done > 0) return Math.min(1, Math.max(0.14, done / 1455));
    } else if (site === "maogai") {
      const d = parse("mao-textbook-map-v1");
      const done = d?.done ? Object.keys(d.done).length : (d?.answered ? Object.keys(d.answered).length : 0);
      if (done > 0) return Math.min(1, Math.max(0.14, done / 1114));
    } else if (site === "biochem") {
      const d = parse("bc-site-v1");
      const done = d?.quiz ? Object.keys(d.quiz).length : (d?.marks ? Object.keys(d.marks).length : 0);
      if (done > 0) return Math.min(1, Math.max(0.14, done / 200));
    } else if (site === "cellbio") {
      const d = parse("cb-site-v1");
      const done = d?.quiz ? Object.keys(d.quiz).length : (d?.marks ? Object.keys(d.marks).length : 0);
      if (done > 0) return Math.min(1, Math.max(0.14, done / 250));
    }
  } catch {}
  return 0.72; // Graceful waxing gibbous default
}

let currentLit = readMasteryLit();

function ensureBackdropNodes() {
  if (!stageCanvas) {
    stageCanvas = document.createElement("canvas");
    stageCanvas.className = "stage";
    stageCanvas.setAttribute("aria-hidden", "true");
    document.body.prepend(stageCanvas);
  }
  if (!starsCanvas) {
    starsCanvas = document.createElement("canvas");
    starsCanvas.className = "ascii-stars";
    starsCanvas.setAttribute("aria-hidden", "true");
    document.body.prepend(starsCanvas);
  }
  if (!moonWrap) {
    moonWrap = document.createElement("div");
    moonWrap.className = "ic-backdrop-moon";
    moonWrap.setAttribute("aria-hidden", "true");
    moonCanvas = document.createElement("canvas");
    moonWrap.appendChild(moonCanvas);
    document.body.prepend(moonWrap);
  }
}

function unmountStage() {
  if (stageInstance) {
    stageInstance.destroy();
    stageInstance = null;
  }
}

function unmountAscii() {
  if (starsInstance) {
    starsInstance.destroy();
    starsInstance = null;
  }
  if (moonInstance) {
    moonInstance.destroy();
    moonInstance = null;
  }
}

function syncBackdrops() {
  ensureBackdropNodes();
  const isStill = motion === "still";
  if (appearance === "iroha" || appearance === "indigo") {
    unmountAscii();
    defaultStageRegistry.setOverrides({
      lit: currentLit,
      rain: 0.14,
      beam: 0.2,
      eclipse: 0,
      calm: 1,
    });
    if (!stageInstance && stageCanvas) {
      const inst = mountMoonlitDomeStage(stageCanvas, {
        registry: defaultStageRegistry,
        still: isStill,
      });
      if (inst.ok) stageInstance = inst;
    } else if (stageInstance) {
      stageInstance.setStill(isStill);
      stageInstance.wake();
    }
  } else if (appearance === "plain") {
    unmountStage();
    if (!starsInstance && starsCanvas) {
      starsInstance = mountAsciiStars(starsCanvas, { still: isStill });
    } else if (starsInstance) {
      starsInstance.setStill?.(isStill);
    }
    if (!moonInstance && moonCanvas) {
      moonInstance = mountAsciiMoon(moonCanvas, { names: [], still: isStill });
    } else if (moonInstance) {
      moonInstance.setStill?.(isStill);
    }
  } else {
    unmountStage();
    unmountAscii();
  }
}

function setThemeMeta(content) {
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", content);
}

function triggerRelight() {
  clearTimeout(relightTimer);
  root.setAttribute("data-relight", "");
  defaultStageRegistry.triggerFlash(0.6);
  relightTimer = window.setTimeout(() => root.removeAttribute("data-relight"), 720);
}

function syncHostThemeUI(mode) {
  const isDark = mode !== "paper";
  if (site === "biochem") {
    const target = isDark ? "night" : lightVariant;
    root.setAttribute("data-theme", target);
    document.querySelectorAll("#theme-seg button[data-theme]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.theme === target));
    });
  } else if (site === "cellbio") {
    const target = isDark ? "night" : lightVariant;
    root.setAttribute("data-theme", target);
    const btn = document.getElementById("theme-cycle");
    if (btn) {
      btn.dataset.theme = target;
      const span = btn.querySelector("span");
      if (span) span.textContent = target === "night" ? "深夜" : target === "day" ? "清朗" : "暖纸";
    }
  } else if (site === "exam" || site === "guide") {
    root.setAttribute("data-theme", isDark ? "night" : lightVariant);
  } else if (site === "maogai" || site === "mayuan") {
    root.setAttribute("data-theme", isDark ? "dark" : "light");
    const tb = document.getElementById("theme-btn");
    const rb = document.getElementById("rail-theme");
    if (tb) {
      tb.setAttribute("aria-label", isDark ? "切换到浅色模式" : "切换到深色模式");
      tb.title = isDark ? "切换到纸感浅色" : "切换到 Iroha 观测台暗色";
    }
    if (rb) {
      const sp = rb.querySelector("span");
      if (sp) sp.textContent = isDark ? "浅色" : "深色";
    }
  }
}

function updateStudioUI() {
  const label = document.querySelector(".ir-chip-label");
  if (label) label.textContent = PRESET_SHORT[appearance] || "Iroha";
  if (dockMoonSvg) updateMoonGlyph(dockMoonSvg, currentLit, true);

  document.querySelectorAll("#ir-studio-pop button[data-ir-preset]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.irPreset === appearance));
  });
  const motionBtn = document.querySelector("#ir-studio-pop button[data-ir-motion]");
  if (motionBtn) {
    motionBtn.setAttribute("aria-pressed", String(motion === "still"));
    const tag = motionBtn.querySelector(".ir-pop-val");
    if (tag) tag.textContent = motion === "still" ? "Still" : "Ambient";
  }
}

function applyAppearance(next, { relight = true, preserveLightVariant = null } = {}) {
  if (!PRESETS.includes(next)) return;
  if (preserveLightVariant) lightVariant = preserveLightVariant;
  appearance = next;
  if (DARK_PRESETS.includes(next)) {
    lastDark = next;
    writeLS(STORAGE_LAST_DARK, lastDark);
  }
  writeLS(STORAGE_APPEARANCE, appearance);

  root.dataset.appearance = appearance;
  root.dataset.motion = motion;

  if (appearance !== "paper") {
    root.dataset.iroha = "on";
    root.classList.add("dark");
    root.style.colorScheme = "dark";
  } else {
    delete root.dataset.iroha;
    root.classList.remove("dark");
    root.style.colorScheme = "light";
  }

  setThemeMeta(THEME_META[appearance] || "#06070b");
  syncHostThemeUI(appearance);
  syncBackdrops();
  updateStudioUI();
  syncAllHighlights();

  if (relight && appearance !== "paper" && motion !== "still") {
    triggerRelight();
  }
}

function setMotion(next) {
  motion = next === "still" ? "still" : "ambient";
  root.dataset.motion = motion;
  writeLS(STORAGE_MOTION, motion === "still" ? "still" : null);
  syncBackdrops();
  updateStudioUI();
}

/* ==========================================================================
   Observatory Dock & Native [popover] Menu
   ========================================================================== */
function buildStudioMenu() {
  if (document.getElementById("ir-studio-pop")) return;

  const pop = document.createElement("div");
  pop.id = "ir-studio-pop";
  pop.setAttribute("popover", "");
  pop.setAttribute("role", "region");
  pop.setAttribute("aria-label", "Iroha 视觉与导航控制台");

  const presetItems = [
    ["iroha", "Iroha · 月光星轨", "◈"],
    ["indigo", "Indigo · 靛青描金", "✦"],
    ["plain", "Plain · 生产炭黑", "○"],
    ["paper", "Paper · 纸感浅色", "☼"],
  ]
    .map(
      ([id, label, sym]) =>
        `<button type="button" data-ir-preset="${id}" aria-pressed="${id === appearance}"><span>${label}</span><span>${sym}</span></button>`
    )
    .join("");

  const siteLinks = [
    ["hub", "../index.html", "总站 · 观测台"],
    ["biochem", "../biochem/", "生物化学（上）"],
    ["cellbio", "../cellbio/", "细胞生物学"],
    ["mayuan", "../mayuan/", "马原 · 考点反查"],
    ["maogai", "../maogai/", "毛概 · 复习站"],
  ]
    .map(([key, href, label]) => {
      const current = key === site ? ' aria-current="page"' : "";
      const mark = key === site ? "●" : "↗";
      return `<a href="${href}"${current}><span>${label}</span><span>${mark}</span></a>`;
    })
    .join("");

  pop.innerHTML = `
    <div class="ir-pop-hd">视觉语言</div>
    ${presetItems}
    <div class="ir-pop-sep"></div>
    <div class="ir-pop-hd">动效与光影</div>
    <button type="button" data-ir-motion="toggle" aria-pressed="${motion === "still"}">
      <span>动效模式</span><span class="ir-pop-val">${motion === "still" ? "Still" : "Ambient"}</span>
    </button>
    <button type="button" data-ir-flash="1"><span>Relight 穹顶闪光</span><span>⚡</span></button>
    <div class="ir-pop-sep"></div>
    <div class="ir-pop-hd">复习站直达</div>
    ${siteLinks}
  `;

  document.body.appendChild(pop);

  pop.addEventListener("click", (e) => {
    const presetBtn = e.target.closest("button[data-ir-preset]");
    if (presetBtn) {
      applyAppearance(presetBtn.dataset.irPreset, { relight: true });
      return;
    }
    if (e.target.closest("button[data-ir-motion]")) {
      setMotion(motion === "still" ? "ambient" : "still");
      return;
    }
    if (e.target.closest("button[data-ir-flash]")) {
      if (appearance !== "paper") triggerRelight();
      else applyAppearance(lastDark, { relight: true });
    }
  });

  // Fallback click-outside dismiss for engines lacking native [popover]
  const hasPopover = "popover" in HTMLElement.prototype;
  if (!hasPopover) {
    document.addEventListener("click", (e) => {
      if (pop.hasAttribute("data-ir-open") && !pop.contains(e.target) && !e.target.closest(".ir-chip")) {
        pop.removeAttribute("data-ir-open");
      }
    });
  }
}

function injectDock() {
  if (document.querySelector(".ir-dock")) return;
  buildStudioMenu();

  const dock = document.createElement("div");
  dock.className = "ir-dock";

  const hubLink = document.createElement("a");
  hubLink.className = "ir-hub-link";
  hubLink.href = "../index.html";
  hubLink.title = "返回复习总站";
  hubLink.innerHTML = `<span aria-hidden="true">←</span><span class="ir-hub-label">总站</span>`;

  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "ir-chip";
  chip.setAttribute("aria-label", "打开 Iroha 主题与动效控制台");
  chip.setAttribute("title", "切换 Iroha / Indigo / Plain / 纸感主题");
  if ("popover" in HTMLElement.prototype) {
    chip.setAttribute("popovertarget", "ir-studio-pop");
  } else {
    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      const pop = document.getElementById("ir-studio-pop");
      if (!pop) return;
      if (pop.hasAttribute("data-ir-open")) pop.removeAttribute("data-ir-open");
      else pop.setAttribute("data-ir-open", "");
    });
  }

  dockMoonSvg = renderMoonGlyphSVG({ lit: currentLit, size: 15, waning: true });
  const label = document.createElement("span");
  label.className = "ir-chip-label";
  label.textContent = PRESET_SHORT[appearance] || "Iroha";
  chip.append(dockMoonSvg, label);

  dock.append(hubLink, chip);

  // Choose least-intrusive mount point per site
  if (site === "biochem" || site === "cellbio") {
    const bar = document.querySelector(".bar");
    if (bar) {
      bar.appendChild(dock);
      return;
    }
  } else if (site === "maogai" || site === "mayuan") {
    const actions = document.querySelector(".topbar-actions");
    if (actions) {
      actions.appendChild(dock);
      return;
    }
  }

  // Practice / exam / guide fallback: subtle floating top-right dock
  dock.classList.add("is-floating");
  document.body.appendChild(dock);
}

/* ==========================================================================
   Harmonize Existing Host Theme Controls
   ========================================================================== */
function harmonizeHostThemeControls() {
  if (site === "biochem") {
    const seg = document.getElementById("theme-seg");
    if (seg) {
      seg.addEventListener(
        "click",
        (e) => {
          const btn = e.target.closest("button[data-theme]");
          if (!btn) return;
          const t = btn.dataset.theme;
          if (t === "night") {
            applyAppearance(lastDark, { relight: true });
          } else {
            applyAppearance("paper", { relight: false, preserveLightVariant: t });
          }
        },
        true
      );
    }
  } else if (site === "cellbio") {
    const cycleBtn = document.getElementById("theme-cycle");
    if (cycleBtn) {
      cycleBtn.addEventListener("click", () => {
        queueMicrotask(() => {
          const t = root.getAttribute("data-theme") || "paper";
          if (t === "night") applyAppearance(lastDark, { relight: true });
          else applyAppearance("paper", { relight: false, preserveLightVariant: t });
        });
      });
    }
  } else if (site === "maogai" || site === "mayuan") {
    ["theme-btn", "rail-theme"].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener(
        "click",
        (e) => {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (appearance === "paper") applyAppearance(lastDark, { relight: true });
          else applyAppearance("paper", { relight: false, preserveLightVariant: "light" });
        },
        true
      );
    });
  }
}

/* ==========================================================================
   WAAPI Caterpillar Sliding Highlights
   ========================================================================== */
const HL_SELECTOR = ".tabs, .col-tabs, .seg, .pred-tabs, .wrong-tabs, .theme-seg";
const hlHandles = new Map();

function isTabActive(el) {
  return (
    el.getAttribute("aria-pressed") === "true" ||
    el.getAttribute("aria-selected") === "true" ||
    el.getAttribute("aria-current") === "page" ||
    el.classList.contains("on") ||
    el.classList.contains("active")
  );
}

function scanAndBindHighlights() {
  for (const [node, handle] of hlHandles) {
    if (!node.isConnected) {
      handle.destroy();
      hlHandles.delete(node);
    }
  }
  document.querySelectorAll(HL_SELECTOR).forEach((el) => {
    if (hlHandles.has(el)) return;
    el.setAttribute("data-ir-hl", "");
    const handle = attachSlidingHighlight(el, "button, a", isTabActive);
    hlHandles.set(el, handle);
  });
}

function syncAllHighlights() {
  hlHandles.forEach((handle) => handle.sync(false));
}

/* ==========================================================================
   Native <dialog> Light-Dismiss & Scroll Progress Fallback
   ========================================================================== */
function bindDialogs() {
  document.querySelectorAll("dialog").forEach((dlg) => {
    if (dlg.dataset.irBound === "1") return;
    dlg.dataset.irBound = "1";
    bindDialogLightDismiss(dlg);
  });
}

function injectScrollProgress() {
  if (document.querySelector(".read-progress, .ir-scroll-progress")) return;
  const bar = document.createElement("div");
  bar.className = "ir-scroll-progress";
  bar.setAttribute("aria-hidden", "true");
  document.body.prepend(bar);

  if (!CSS.supports?.("animation-timeline", "scroll()")) {
    const onScroll = () => {
      const scrollable = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const p = Math.min(1, Math.max(0, window.scrollY / scrollable));
      bar.style.setProperty("--ir-scroll-p", p.toFixed(4));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }
}

/* ==========================================================================
   Boot
   ========================================================================== */
function boot() {
  injectDock();
  harmonizeHostThemeControls();
  injectScrollProgress();
  applyAppearance(appearance, { relight: false });
  scanAndBindHighlights();
  bindDialogs();

  let mutTimer = 0;
  const mo = new MutationObserver(() => {
    clearTimeout(mutTimer);
    mutTimer = window.setTimeout(() => {
      scanAndBindHighlights();
      bindDialogs();
      syncAllHighlights();
    }, 90);
  });
  mo.observe(document.body, { childList: true, subtree: true });

  document.addEventListener("click", (e) => {
    if (e.target.closest(HL_SELECTOR)) {
      requestAnimationFrame(() => {
        syncAllHighlights();
      });
    }
  });

  window.addEventListener("hashchange", () => {
    requestAnimationFrame(() => {
      currentLit = readMasteryLit();
      if (dockMoonSvg) updateMoonGlyph(dockMoonSvg, currentLit, true);
      defaultStageRegistry.setOverrides({ lit: currentLit });
      scanAndBindHighlights();
      syncAllHighlights();
    });
  });

  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_APPEARANCE && e.newValue && PRESETS.includes(e.newValue) && e.newValue !== appearance) {
      applyAppearance(e.newValue, { relight: false });
    } else if (e.key === STORAGE_MOTION) {
      setMotion(e.newValue === "still" ? "still" : "ambient");
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}
