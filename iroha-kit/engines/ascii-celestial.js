/**
 * Iroha / SelenAPI — 3D ASCII Moon Sphere & Twinkling ASCII Starfield
 * Reverse-engineered from SelenAPI's 95615.js modules 38765 & 48316.
 * Includes a deterministic offline procedural lunar albedo generator so zero
 * external webp assets are required (optional `albedoUrl` supported).
 */

import { isMotionEnabled } from "./easing-and-waapi.js";

const MOON_RAMP = " .:+*#%@";
const HEX_SCRAMBLE = "0123456789abcdef";
const STAR_RAMP = " .·:+*";
const SHIMMER_BANDS = [
  [170, 20, 7.2, 0.26],
  [118, 130, 5.4, 0.2],
  [260, -60, 11, 0.16],
];
const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const DEG = Math.PI / 180;
const LIGHT_DIR = (() => {
  const [x, y, z] = [-0.38, -0.32, 0.87];
  const len = Math.hypot(x, y, z);
  return [x / len, y / len, z / len];
})();
const LIGHT_2D = (() => {
  const len = Math.hypot(LIGHT_DIR[0], LIGHT_DIR[1]);
  return [LIGHT_DIR[0] / len, LIGHT_DIR[1] / len];
})();

let cachedProceduralAlbedo = null;

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}

function fbm(x, y) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    sum += amp * valueNoise(x * freq, y * freq);
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum / 0.9375;
}

/**
 * Generates an offline deterministic lunar maria + crater albedo Float32Array.
 */
export function generateProceduralMoonAlbedo(size = 192) {
  if (cachedProceduralAlbedo && cachedProceduralAlbedo.size === size) {
    return cachedProceduralAlbedo;
  }
  const data = new Float32Array(size * size);
  const craters = [
    [0.34, 0.38, 0.14, -0.18],
    [0.62, 0.28, 0.11, -0.14],
    [0.48, 0.56, 0.18, -0.16],
    [0.68, 0.62, 0.13, -0.15],
    [0.29, 0.61, 0.09, -0.12],
    [0.54, 0.22, 0.07, -0.11],
  ];
  for (let py = 0; py < size; py++) {
    const ny = (py / (size - 1)) * 2 - 1;
    for (let px = 0; px < size; px++) {
      const nx = (px / (size - 1)) * 2 - 1;
      const u = px / size;
      const v = py / size;
      const maria = Math.max(0, Math.min(1, (fbm(nx * 2.1 + 4.1, ny * 2.1 - 1.7) - 0.36) * 2.4));
      const grain = fbm(nx * 8.5 + 1.2, ny * 8.5 + 3.4);
      let alb = 0.64 - maria * 0.26 + (grain - 0.5) * 0.12;
      for (const [cx, cy, r, depth] of craters) {
        const d = Math.hypot(u - cx, v - cy) / r;
        if (d < 1.15) {
          if (d < 0.85) alb += depth * (1 - d / 0.85);
          else alb += Math.abs(depth) * 0.35 * (1 - Math.abs(d - 0.96) / 0.19);
        }
      }
      data[py * size + px] = Math.max(0.05, Math.min(1, alb));
    }
  }
  cachedProceduralAlbedo = { size, data };
  return cachedProceduralAlbedo;
}

function sampleAlbedo(albedo, nx, ny) {
  const { size, data } = albedo;
  const gx = Math.min(size - 1.001, Math.max(0, ((nx + 1) / 2) * size - 0.5));
  const gy = Math.min(size - 1.001, Math.max(0, ((ny + 1) / 2) * size - 0.5));
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const at = (x, y) => data[y * size + x];
  return (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) +
    (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
}

function shadeSphere(albedo, nx, ny) {
  const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
  const normAlb = (sampleAlbedo(albedo, nx, ny) - 0.27) / 0.35;
  const surface = 0.44 + 0.56 * Math.max(-0.2, normAlb);
  const ndl = nx * LIGHT_DIR[0] + ny * LIGHT_DIR[1] + nz * LIGHT_DIR[2];
  // Lommel-Seeliger-like lunar retroreflection
  const lit = (ndl > 0 ? Math.sqrt(Math.min(1, (2 * ndl) / (ndl + nz))) : 0) * surface;
  return [Math.max(0.07 + 0.05 * surface, lit), Math.min(1, Math.max(0, 1 - normAlb))];
}

function pickRandom(str) {
  return str[Math.floor(Math.random() * str.length)];
}

/**
 * Mounts the 3D ASCII Moon onto a container or `<canvas>`.
 * Features 4x supersampled 6x12 cosine-similarity silhouette glyph matching,
 * 4x4 Bayer dithering, 3 shimmer waves, 13s sweep, and gold model pop-ins.
 */
export function mountAsciiMoon(canvas, { names = [], still = false, albedoUrl = null } = {}) {
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return { setNames() {}, destroy() {} };

  let albedo = generateProceduralMoonAlbedo(192);
  let modelNames = [...names];
  let isStill = still;
  let disposed = false;

  if (albedoUrl) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (disposed || !img.naturalWidth || !img.naturalHeight) return;
      const side = Math.min(img.naturalWidth, img.naturalHeight, 512);
      const off = document.createElement("canvas");
      off.width = off.height = side;
      const octx = off.getContext("2d", { willReadFrequently: true });
      if (!octx) return;
      try {
        octx.drawImage(img, 0, 0, side, side);
        const px = octx.getImageData(0, 0, side, side).data;
        const data = new Float32Array(side * side);
        for (let i = 0; i < data.length; i++) data[i] = px[i * 4] / 255;
        albedo = { size: side, data };
        rebuild();
        render(performance.now());
      } catch (err) {
        console.warn("[iroha-ascii-moon] Unable to read albedoUrl pixels:", err);
      }
    };
    img.onerror = () => {
      console.warn("[iroha-ascii-moon] Failed to load albedoUrl; keeping procedural albedo.");
    };
    img.src = albedoUrl;
  }

  let cols = 0;
  let rows = 0;
  let cellW = 7;
  const cellH = 13;
  let baselinePad = 1;
  let cx = 0;
  let cy = 0;
  let radius = 100;
  let cellKind = new Uint8Array(0);
  let baseLevel = new Float32Array(0);
  let cellAlpha = new Float32Array(0);
  let cellLight = new Float32Array(0);
  let sweepProj = new Float32Array(0);
  let waveLUT = new Float32Array(0);
  let rimGlyph = [];
  let buckets = [];
  let occupied = new Uint8Array(0);
  let revealDelay = new Float32Array(0);
  let activeLabels = [];
  let lastSpawn = 0;
  let colorKey = "";
  let palette = [];
  const revealStart = performance.now();

  const parseRGB = (str, fallback) => {
    ctx.fillStyle = fallback;
    ctx.fillStyle = str || fallback;
    const v = String(ctx.fillStyle);
    return v.startsWith("#")
      ? [1, 3, 5].map((i) => Number.parseInt(v.slice(i, i + 2), 16))
      : (v.match(/[\d.]+/g) ?? ["236", "238", "247"]).slice(0, 3).map(Number);
  };

  const rebuild = () => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const fontFamily = getComputedStyle(canvas).fontFamily || "monospace";
    ctx.font = `500 11px ${fontFamily}`;
    ctx.textBaseline = "top";
    cellW = Math.max(5, ctx.measureText("M").width);
    baselinePad = Math.round((cellH - 11) / 2);
    cols = Math.floor(rect.width / cellW);
    rows = Math.floor(rect.height / cellH);
    cx = rect.width / 2;
    cy = rect.height / 2;
    radius = Math.max(24, Math.min(rect.width, rect.height) / 2 - 22);

    const total = cols * rows;
    cellKind = new Uint8Array(total);
    baseLevel = new Float32Array(total);
    cellAlpha = new Float32Array(total);
    cellLight = new Float32Array(total);
    sweepProj = new Float32Array(total);
    waveLUT = new Float32Array(total * SHIMMER_BANDS.length * 2);
    rimGlyph = Array.from({ length: total }, () => "");
    occupied = new Uint8Array(total);
    revealDelay = new Float32Array(total);
    const mariaMap = new Float32Array(total);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const nx = ((c + 0.5) * cellW - cx) / radius;
        const ny = ((r + 0.5) * cellH - cy) / radius;
        if (nx * nx + ny * ny > 1) continue;
        const idx = r * cols + c;
        let lSum = 0;
        let mSum = 0;
        for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
          let sx = ((c + ox) * cellW - cx) / radius;
          let sy = ((r + oy) * cellH - cy) / radius;
          const h = Math.hypot(sx, sy);
          if (h > 0.999) { sx *= 0.999 / h; sy *= 0.999 / h; }
          const [lit, maria] = shadeSphere(albedo, sx, sy);
          lSum += lit;
          mSum += maria;
        }
        cellKind[idx] = 1;
        cellLight[idx] = lSum / 4;
        mariaMap[idx] = mSum / 4;
      }
    }

    // Build 4x supersampled 6x12 limb silhouette glyph templates
    const templates = (() => {
      const tw = Math.ceil(cellW * 4);
      const th = cellH * 4;
      const off = document.createElement("canvas");
      off.width = tw;
      off.height = th;
      const octx = off.getContext("2d", { willReadFrequently: true });
      if (!octx) return [];
      octx.font = `500 44px ${fontFamily}`;
      octx.textBaseline = "top";
      octx.fillStyle = "#fff";
      return Array.from("_-¯'`.,/\\|()", (ch) => {
        octx.clearRect(0, 0, tw, th);
        octx.fillText(ch, 0, baselinePad * 4);
        const px = octx.getImageData(0, 0, tw, th).data;
        const ink = new Float32Array(72);
        for (let y = 0; y < th; y++) {
          const gy = Math.min(11, Math.floor((12 * y) / th));
          for (let x = 0; x < tw; x++) {
            const gx = Math.min(5, Math.floor((6 * x) / tw));
            ink[6 * gy + gx] += px[(y * tw + x) * 4 + 3] / 255;
          }
        }
        let normSq = 0;
        for (const v of ink) normSq += v * v;
        return { glyph: ch, ink, norm: Math.sqrt(normSq) || 1 };
      });
    })();

    // Match limb cells by cosine similarity
    const rMinX = Math.max(0, Math.floor((cx - radius) / cellW) - 1);
    const rMaxX = Math.min(cols - 1, Math.ceil((cx + radius) / cellW) + 1);
    const rMinY = Math.max(0, Math.floor((cy - radius) / cellH) - 1);
    const rMaxY = Math.min(rows - 1, Math.ceil((cy + radius) / cellH) + 1);
    const inkBuf = new Float32Array(72);
    const candidates = new Map();

    for (let r = rMinY; r <= rMaxY; r++) {
      for (let c = rMinX; c <= rMaxX; c++) {
        let mass = 0;
        let sq = 0;
        for (let gy = 0; gy < 12; gy++) {
          for (let gx = 0; gx < 6; gx++) {
            const sx = c * cellW + ((gx + 0.5) * cellW) / 6;
            const sy = r * cellH + ((gy + 0.5) * cellH) / 12;
            const dist = Math.abs(Math.hypot(sx - cx, sy - cy) - radius);
            const ink = Math.max(0, 1 - dist / 1.3);
            inkBuf[6 * gy + gx] = ink;
            mass += ink;
            sq += ink * ink;
          }
        }
        if (mass < 3.5) continue;
        let bestGlyph = "";
        let bestScore = -1;
        for (const tpl of templates) {
          let dot = 0;
          for (let i = 0; i < 72; i++) dot += tpl.ink[i] * inkBuf[i];
          const score = dot / (tpl.norm * Math.sqrt(sq));
          if (score > bestScore) { bestScore = score; bestGlyph = tpl.glyph; }
        }
        const idx = r * cols + c;
        const px = (c + 0.5) * cellW;
        const py = (r + 0.5) * cellH;
        const nx = (px - cx) / radius;
        const ny = (py - cy) / radius;
        const nLen = Math.hypot(nx, ny) || 1;
        candidates.set(idx, {
          glyph: bestGlyph,
          mass,
          flat: Math.abs((cy - py) / cellW) > Math.abs((px - cx) / cellH),
          light: shadeSphere(albedo, (nx / nLen) * 0.97, (ny / nLen) * 0.97)[0],
        });
      }
    }

    for (const [idx, cand] of candidates) {
      const neighbors = cand.flat ? [idx - cols, idx + cols] : [idx - 1, idx + 1];
      const suppressed = neighbors.some((nIdx) => {
        const nb = candidates.get(nIdx);
        return nb && (nb.mass > cand.mass || (nb.mass === cand.mass && nIdx < idx));
      });
      if (suppressed) continue;
      cellKind[idx] = 2;
      rimGlyph[idx] = cand.glyph;
      cellAlpha[idx] = Math.min(1, 0.32 + 0.68 * cand.light);
      if (!mariaMap[idx]) {
        const nx = ((idx % cols) + 0.5) * cellW - cx;
        const ny = (Math.floor(idx / cols) + 0.5) * cellH - cy;
        const h = Math.max(1, Math.hypot(nx / radius, ny / radius));
        mariaMap[idx] = shadeSphere(albedo, (nx / radius / h) * 0.98, (ny / radius / h) * 0.98)[1];
      }
    }

    const grouped = [[], [], [], []];
    for (let idx = 0; idx < total; idx++) {
      if (!cellKind[idx]) continue;
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const px = c * cellW;
      const py = r * cellH;
      const dither = BAYER_4X4[(r % 4) * 4 + (c % 4)] - 0.5;
      const lit = cellLight[idx];
      if (cellKind[idx] === 1) {
        baseLevel[idx] = (lit <= 1 ? 4 * lit : 4 + 8 * (lit - 1)) + 0.55 * dither;
        cellAlpha[idx] = Math.min(1, 0.3 + 0.75 * lit);
      }
      sweepProj[idx] = -((px - cx) * LIGHT_2D[0]) - ((py - cy) * LIGHT_2D[1]);
      SHIMMER_BANDS.forEach(([wavelength, angleDeg, , amp], bi) => {
        const phase = ((2 * Math.PI) / wavelength) * (px * Math.cos(angleDeg * DEG) + py * Math.sin(angleDeg * DEG));
        waveLUT[(idx * SHIMMER_BANDS.length + bi) * 2] = amp * Math.sin(phase);
        waveLUT[(idx * SHIMMER_BANDS.length + bi) * 2 + 1] = amp * Math.cos(phase);
      });
      grouped[Math.min(3, Math.round(3 * mariaMap[idx]))].push(idx);
      revealDelay[idx] = 0.8 * Math.min(1, Math.hypot(px - cx, py - cy) / radius) + 0.2 * Math.random();
    }
    buckets = grouped.map((arr) => Int32Array.from(arr));
    activeLabels = [];
  };

  const spawnLabel = (now) => {
    const used = new Set(activeLabels.map((l) => l.text));
    const pool = modelNames.filter((n) => !used.has(n) && n.length + 2 <= cols);
    if (!pool.length || rows < 3 || cols < 10) return;
    const text = pool[Math.floor(Math.random() * pool.length)];
    for (let attempt = 0; attempt < 60; attempt++) {
      const row = Math.floor(Math.random() * rows);
      const col = Math.floor(Math.random() * (cols - text.length - 1)) + 1;
      let fits = true;
      for (let i = 0; i < text.length + 2; i++) {
        const idx = row * cols + col - 1 + i;
        if (cellKind[idx] !== 1 || cellLight[idx] < 0.42) { fits = false; break; }
      }
      if (!fits) continue;
      if (!activeLabels.every((l) => Math.abs(l.row - row) > 4)) continue;
      activeLabels.push({
        text,
        row,
        col,
        born: now,
        order: Array.from(text, () => Math.random()),
      });
      return;
    }
  };

  const render = (now) => {
    const cs = getComputedStyle(canvas);
    const moonCol = cs.getPropertyValue("--moon").trim();
    const lampCol = cs.getPropertyValue("--lamp").trim();
    const goldCol = cs.getPropertyValue("--iroha-gold").trim() || "#dcc25a";
    if (colorKey !== moonCol + lampCol) {
      colorKey = moonCol + lampCol;
      const a = parseRGB(moonCol, "#eceef7");
      const b = parseRGB(lampCol, "#8a90d8");
      palette = [0, 1, 2, 3].map((i) => {
        const mix = (0.5 * i) / 3;
        return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * mix)).join(" ")})`;
      });
    }

    const rect = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
    occupied.fill(0);

    const drawLabels = [];
    activeLabels = activeLabels.filter((l) => now - l.born < 3900);
    for (const label of activeLabels) {
      const age = now - label.born;
      const baseIdx = label.row * cols + label.col;
      if (baseIdx > 0) occupied[baseIdx - 1] = 1;
      if (baseIdx + label.text.length < occupied.length) occupied[baseIdx + label.text.length] = 1;
      [...label.text].forEach((ch, ci) => {
        const ord = label.order[ci];
        const settled = age >= 700 * ord && age < 3300 + (1 - ord) * 600;
        if (baseIdx + ci < occupied.length) occupied[baseIdx + ci] = 1;
        drawLabels.push([baseIdx + ci, settled ? ch : pickRandom(HEX_SCRAMBLE), settled]);
      });
    }

    const animate = !isStill && isMotionEnabled();
    const sec = now / 1000;
    const bandCos = animate ? SHIMMER_BANDS.map(([, , speed]) => Math.cos((2 * Math.PI * sec) / speed)) : [0, 0, 0];
    const bandSin = animate ? SHIMMER_BANDS.map(([, , speed]) => Math.sin((2 * Math.PI * sec) / speed)) : [0, 0, 0];
    const cycle = now % 13000;
    const sweepRange = radius + 102;
    const sweepPos = animate && cycle < 7000 ? -sweepRange + (2 * sweepRange * cycle) / 7000 : Infinity;
    const revealP = animate ? Math.min(1, Math.max(0, (now - revealStart) / 560)) : 1;

    buckets.forEach((indices, bi) => {
      ctx.fillStyle = palette[bi];
      for (let k = 0; k < indices.length; k++) {
        const idx = indices[k];
        if (occupied[idx]) continue;
        const threshold = 0.86 * revealDelay[idx];
        if (revealP < 1 && revealP < threshold) continue;
        const x = (idx % cols) * cellW;
        const y = Math.floor(idx / cols) * cellH + baselinePad;
        if (revealP < 1 && revealP < threshold + 0.14) {
          ctx.globalAlpha = 0.55;
          ctx.fillText(pickRandom(HEX_SCRAMBLE), x, y);
          continue;
        }
        let wave = 0;
        for (let b = 0; b < SHIMMER_BANDS.length; b++) {
          const offset = (idx * SHIMMER_BANDS.length + b) * 2;
          wave += waveLUT[offset] * bandCos[b] - waveLUT[offset + 1] * bandSin[b];
        }
        if (cellKind[idx] === 2) {
          ctx.globalAlpha = Math.min(1, cellAlpha[idx] * (1 + 0.08 * wave));
          ctx.fillText(rimGlyph[idx], x, y);
        } else {
          const d = (sweepProj[idx] - sweepPos) / 34;
          const beam = d * d < 9 ? 1.1 * Math.exp(-d * d) : 0;
          const rampIdx = Math.min(MOON_RAMP.length - 1, Math.floor(baseLevel[idx] + 0.5 + wave + beam));
          if (rampIdx <= 0) continue;
          ctx.globalAlpha = Math.min(1, cellAlpha[idx] * (1 + 0.06 * wave + 0.18 * beam));
          ctx.fillText(MOON_RAMP[rampIdx], x, y);
        }
      }
    });

    if (revealP >= 1 && drawLabels.length) {
      ctx.fillStyle = goldCol;
      for (const [idx, ch, settled] of drawLabels) {
        ctx.globalAlpha = settled ? 1 : 0.5;
        ctx.fillText(ch, (idx % cols) * cellW, Math.floor(idx / cols) * cellH + baselinePad);
      }
    }
    ctx.globalAlpha = 1;
  };

  rebuild();
  if (modelNames.length && (isStill || !isMotionEnabled())) {
    spawnLabel(-700);
    spawnLabel(-700);
  }
  render(performance.now());

  let rafId = 0;
  let lastFrame = 0;
  let visible = true;

  const loop = (now) => {
    rafId = requestAnimationFrame(loop);
    if (now - lastFrame < 70) return; // ~14fps gate
    lastFrame = now;
    if (!isStill && isMotionEnabled() && modelNames.length && activeLabels.length < 3 && now - lastSpawn > 1300) {
      lastSpawn = now;
      spawnLabel(now);
    }
    render(now);
  };

  const syncLoop = () => {
    cancelAnimationFrame(rafId);
    rafId = 0;
    const rect = canvas.getBoundingClientRect();
    if (!isStill && isMotionEnabled() && visible && rect.width > 0 && rect.height > 0 && document.visibilityState === "visible") {
      rafId = requestAnimationFrame(loop);
    }
  };

  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncLoop();
  });
  const ro = new ResizeObserver(() => {
    rebuild();
    render(performance.now());
    syncLoop();
  });
  io.observe(canvas);
  ro.observe(canvas);
  document.addEventListener("visibilitychange", syncLoop);
  syncLoop();

  return {
    setNames: (nextNames) => {
      modelNames = [...nextNames];
      render(performance.now());
    },
    setStill: (next) => {
      isStill = Boolean(next);
      render(performance.now());
      syncLoop();
    },
    destroy: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", syncLoop);
    },
  };
}

/**
 * Mounts the collision-excluded ASCII twinkling starfield (module 48316).
 * Throttled to ~7fps (140ms frame gate) with 2.5% flare stars (`-`, `|`, `·`).
 */
export function mountAsciiStars(canvas, { still = false } = {}) {
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return { setStill() {}, destroy() {} };

  let isStill = still;
  let cellW = 7;
  const cellH = 13;
  let baselinePad = 1;
  let stars = [];
  let cols = 0;
  let rows = 0;
  let colors = ["#f3f4f6", "#6ea2ff"];

  const rebuild = () => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      cols = 0;
      rows = 0;
      return;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cs = getComputedStyle(canvas);
    ctx.font = `500 11px ${cs.fontFamily || "monospace"}`;
    ctx.textBaseline = "top";
    cellW = Math.max(5, ctx.measureText("M").width);
    baselinePad = Math.round((cellH - 11) / 2);
    colors = [cs.getPropertyValue("--moon").trim() || colors[0], cs.getPropertyValue("--lamp").trim() || colors[1]];

    cols = Math.floor(rect.width / cellW);
    rows = Math.floor(rect.height / cellH);
    if (cols < 6 || rows < 6) return;
    const taken = new Set();
    stars = [];
    const targetCount = Math.round((rect.width * rect.height) / 7200);
    for (let attempts = 0; stars.length < targetCount && attempts < targetCount * 4; attempts++) {
      const flare = Math.random() < 0.025;
      const margin = flare ? 2 : 1;
      const col = margin + Math.floor(Math.random() * Math.max(1, cols - margin * 2));
      const row = margin + Math.floor(Math.random() * Math.max(1, rows - margin * 2));
      let clear = true;
      for (let dy = -margin; dy <= margin && clear; dy++) {
        for (let dx = -margin; dx <= margin; dx++) {
          const nx = col + dx;
          const ny = row + dy;
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
          if (taken.has(ny * cols + nx)) { clear = false; break; }
        }
      }
      if (!clear) continue;
      taken.add(row * cols + col);
      stars.push({
        col,
        row,
        base: flare ? 0.85 : 0.12 + 0.6 * Math.pow(Math.random(), 2.4),
        swing: flare ? 0.15 : 0.12 + 0.2 * Math.random(),
        speed: (2 * Math.PI) / (3 + 7 * Math.random()),
        phase: 2 * Math.PI * Math.random(),
        flare,
        cool: Math.random() < 0.3,
      });
    }
  };

  const drawChar = (ch, col, row) => ctx.fillText(ch, col * cellW, row * cellH + baselinePad);

  const render = (now) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    ctx.clearRect(0, 0, rect.width, rect.height);
    const animate = !isStill && isMotionEnabled();
    const sec = now / 1000;
    for (const s of stars) {
      const wave = animate ? Math.sin(s.phase + s.speed * sec) : 0;
      const b = Math.min(1, Math.max(0, s.base + s.swing * wave));
      const ri = Math.round(b * (STAR_RAMP.length - 1));
      if (ri <= 0) continue;
      ctx.fillStyle = colors[s.cool ? 1 : 0];
      ctx.globalAlpha = 0.25 + 0.6 * b;
      drawChar(STAR_RAMP[ri], s.col, s.row);
      if (!s.flare) continue;
      const fh = Math.max(0, (b - 0.75) / 0.25);
      if (fh <= 0) continue;
      ctx.globalAlpha = 0.18 + 0.4 * fh;
      drawChar("-", s.col - 1, s.row);
      drawChar("-", s.col + 1, s.row);
      drawChar("|", s.col, s.row - 1);
      drawChar("|", s.col, s.row + 1);
      if (fh > 0.6) {
        ctx.globalAlpha = 0.12 + 0.2 * fh;
        if (s.col - 2 >= 0) drawChar("·", s.col - 2, s.row);
        if (s.col + 2 < cols) drawChar("·", s.col + 2, s.row);
      }
    }
    ctx.globalAlpha = 1;
  };

  rebuild();
  render(0);

  let rafId = 0;
  let lastFrame = 0;
  const loop = (now) => {
    rafId = requestAnimationFrame(loop);
    if (now - lastFrame < 140) return; // ~7fps gate
    lastFrame = now;
    render(now);
  };
  const syncLoop = () => {
    cancelAnimationFrame(rafId);
    rafId = 0;
    if (!isStill && isMotionEnabled() && cols > 0 && rows > 0 && document.visibilityState === "visible") {
      rafId = requestAnimationFrame(loop);
    }
  };
  const ro = new ResizeObserver(() => {
    rebuild();
    render(performance.now());
    syncLoop();
  });
  ro.observe(canvas);
  document.addEventListener("visibilitychange", syncLoop);
  syncLoop();

  return {
    setStill: (next) => {
      isStill = Boolean(next);
      render(performance.now());
      syncLoop();
    },
    destroy: () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      document.removeEventListener("visibilitychange", syncLoop);
    },
  };
}
