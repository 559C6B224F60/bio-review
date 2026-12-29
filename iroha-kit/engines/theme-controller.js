/**
 * Iroha / SelenAPI — Theme, Appearance, Motion & Navigation Layout Controller
 * Unlocks all three dark design languages ("plain" | "iroha" | "indigo"),
 * triggers the signature 720ms `data-relight` flash + WebGL2 uFlash pulse,
 * and persists preferences using Iroha's exact localStorage keys.
 */

import { defaultStageRegistry, mountMoonlitDomeStage } from "./stage-webgl2.js";

const STORAGE_APPEARANCE = "iroha:shift:v1";
const STORAGE_MOTION = "iroha:ambient:v1";
const STORAGE_NAV = "iroha:nav-layout:v1";

const THEME_META_COLOR = {
  plain: "#0f1115",
  iroha: "#06070b",
  indigo: "#141a3b",
};

export function createIrohaThemeController({
  stageCanvas = null,
  registry = defaultStageRegistry,
  defaultAppearance = "iroha",
} = {}) {
  const root = document.documentElement;
  let stageInstance = null;
  let relightTimer = 0;

  const read = (key, fallback) => {
    try { return window.localStorage.getItem(key) || fallback; } catch { return fallback; }
  };
  const write = (key, value) => {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {}
  };

  let appearance = read(STORAGE_APPEARANCE, defaultAppearance);
  if (!["plain", "iroha", "indigo"].includes(appearance)) appearance = defaultAppearance;
  let motion = read(STORAGE_MOTION, "ambient") === "still" ? "still" : "ambient";
  let navLayout = read(STORAGE_NAV, "top") === "side" ? "side" : "top";
  let stageEnabled = appearance !== "plain";

  const syncStageMount = () => {
    if (!stageCanvas) return;
    const shouldMount = stageEnabled && appearance !== "plain";
    if (shouldMount && !stageInstance) {
      const next = mountMoonlitDomeStage(stageCanvas, { registry, still: motion === "still" });
      if (next.ok) stageInstance = next;
    } else if (!shouldMount && stageInstance) {
      stageInstance.destroy();
      stageInstance = null;
    } else if (stageInstance) {
      stageInstance.setStill(motion === "still");
      stageInstance.wake();
    }
  };

  const applyThemeMeta = () => {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", THEME_META_COLOR[appearance] || "#06070b");
  };

  const triggerRelight = () => {
    clearTimeout(relightTimer);
    root.setAttribute("data-relight", "");
    registry.triggerFlash(0.6);
    relightTimer = window.setTimeout(() => root.removeAttribute("data-relight"), 720);
  };

  const setAppearance = (next, { relight = true } = {}) => {
    if (!["plain", "iroha", "indigo"].includes(next)) return;
    appearance = next;
    root.classList.add("dark");
    root.style.colorScheme = "dark";
    root.dataset.appearance = appearance;
    if (document.body) document.body.dataset.themePreset = "iroha";
    stageEnabled = appearance !== "plain";
    write(STORAGE_APPEARANCE, appearance);
    applyThemeMeta();
    syncStageMount();
    if (relight && motion !== "still") triggerRelight();
  };

  const setMotion = (next) => {
    motion = next === "still" ? "still" : "ambient";
    root.dataset.motion = motion;
    write(STORAGE_MOTION, motion === "still" ? "still" : null);
    if (stageInstance) stageInstance.setStill(motion === "still");
  };

  const setNavLayout = (next) => {
    navLayout = next === "side" ? "side" : "top";
    write(STORAGE_NAV, navLayout);
    return navLayout;
  };

  // Initial sync without relight flash
  setAppearance(appearance, { relight: false });
  setMotion(motion);

  return {
    get state() {
      return { appearance, motion, navLayout, stageEnabled, stageActive: Boolean(stageInstance?.ok) };
    },
    setAppearance,
    setMotion,
    setNavLayout,
    triggerRelight,
    registry,
    destroy: () => {
      clearTimeout(relightTimer);
      root.removeAttribute("data-relight");
      stageInstance?.destroy();
      stageInstance = null;
    },
  };
}
