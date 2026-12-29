/**
 * Iroha / SelenAPI — Procedural & Motion Engines Barrel Export
 */
export {
  isMotionEnabled,
  springStep,
  moveSlidingHighlight,
  attachSlidingHighlight,
  captureFlip,
  playFlip,
  tweenValue,
  navigateWithViewTransition,
  closeTopLayer,
  bindDialogLightDismiss,
} from "./easing-and-waapi.js";

export {
  StageAnchorRegistry,
  defaultStageRegistry,
  mountMoonlitDomeStage,
} from "./stage-webgl2.js";

export {
  generateProceduralMoonAlbedo,
  mountAsciiMoon,
  mountAsciiStars,
} from "./ascii-celestial.js";

export {
  buildMoonPhasePath,
  renderMoonGlyphSVG,
  updateMoonGlyph,
  renderLunarOrrery,
} from "./celestial-svg.js";

export { createIrohaThemeController } from "./theme-controller.js";
