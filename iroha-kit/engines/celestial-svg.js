/**
 * Iroha / SelenAPI — Dynamic SVG Moon Glyph & 30-Day Lunar Orrery Renderer
 * Mirrors module 14663 (MoonGlyph) and the .ic-orrery CSS contract in 66097.css.
 */

const SVG_NS = "http://www.w3.org/2000/svg";

function el(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  return node;
}

export function buildMoonPhasePath(lit, r = 7, cx = 8, cy = 8) {
  const h = Math.min(1, Math.max(0, lit));
  const rx = r * Math.abs(2 * h - 1);
  const sweep = h > 0.5 ? 1 : 0;
  return `M${cx},${cy - r} A${r},${r} 0 0 1 ${cx},${cy + r} A${rx.toFixed(2)},${r} 0 0 ${sweep} ${cx},${cy - r}Z`;
}

let glyphIdCounter = 0;

/**
 * Creates a crisp 16x16 dual-arc lunar phase SVG glyph.
 */
export function renderMoonGlyphSVG({ lit = 0.72, size = 16, waning = true, title = "" } = {}) {
  const clipId = `iroha-moon-clip-${++glyphIdCounter}`;
  const svg = el("svg", {
    width: size,
    height: size,
    viewBox: "0 0 16 16",
    focusable: "false",
    "data-moon-glyph": "",
    "aria-hidden": title ? undefined : "true",
    role: title ? "img" : undefined,
  });
  if (title) {
    const t = el("title");
    t.textContent = title;
    svg.appendChild(t);
  }
  const defs = el("defs");
  const clip = el("clipPath", { id: clipId });
  clip.appendChild(el("circle", { cx: 8, cy: 8, r: 7 }));
  defs.appendChild(clip);
  svg.appendChild(defs);

  svg.appendChild(el("circle", { cx: 8, cy: 8, r: 7, class: "moon-glyph-dark" }));
  const litNode = el("path", {
    d: buildMoonPhasePath(lit, 7, 8, 8),
    class: "moon-glyph-lit",
    "clip-path": `url(#${clipId})`,
    transform: waning ? "matrix(-1 0 0 1 16 0)" : undefined,
  });
  litNode.dataset.role = "lit";
  svg.appendChild(litNode);
  svg.appendChild(el("circle", { cx: 8, cy: 8, r: 7, class: "moon-glyph-rim" }));
  return svg;
}

export function updateMoonGlyph(svg, lit, waning = true) {
  const litNode = svg?.querySelector('[data-role="lit"]');
  if (!litNode || litNode.tagName.toLowerCase() !== "path") return;
  litNode.setAttribute("d", buildMoonPhasePath(lit, 7, 8, 8));
  if (waning) litNode.setAttribute("transform", "matrix(-1 0 0 1 16 0)");
  else litNode.removeAttribute("transform");
}

/**
 * Renders the 30-day astronomical radial Lunar Orrery inside a `.ic-orrery` container.
 */
export function renderLunarOrrery(container, { days = [], runwayDays = 9, moonLit = 0.72, onSelectDay } = {}) {
  if (!container) return;
  container.innerHTML = "";

  const size = 340;
  const cx = 170;
  const cy = 170;
  const innerR = 78;
  const maxBar = 58;
  const maxVal = Math.max(1, ...days.map((d) => d.value));

  const svg = el("svg", { viewBox: `0 0 ${size} ${size}`, role: "img", "aria-label": "30-day Lunar Usage Orrery" });
  const title = el("title");
  title.textContent = "30-Day Lunar Usage Orrery";
  svg.appendChild(title);

  // Concentric reference rings
  svg.appendChild(el("circle", { cx, cy, r: innerR, class: "ic-orrery-ring" }));
  svg.appendChild(el("circle", { cx, cy, r: innerR + maxBar + 8, class: "ic-orrery-ring", opacity: 0.45 }));

  const caption = document.createElement("figcaption");
  const setCaptionParts = (parts) => {
    const nodes = parts.map(([kind, text]) => {
      if (kind === "b") {
        const b = document.createElement("b");
        b.textContent = String(text);
        return b;
      }
      return document.createTextNode(String(text));
    });
    caption.replaceChildren(...nodes);
  };
  const defaultCap = () => {
    const today = days[days.length - 1];
    if (today) {
      setCaptionParts([
        ["t", "近 30 天星轨 · 今日 "],
        ["b", today.label],
        ["t", " · 预计可用 "],
        ["b", `${runwayDays} 天`],
      ]);
    } else {
      setCaptionParts([["t", "近 30 天星轨"]]);
    }
  };
  defaultCap();

  const total = Math.max(1, days.length);
  days.forEach((day, i) => {
    const angle = -Math.PI / 2 + (i / total) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const isWeek = i % 7 === 0;
    const isToday = i === total - 1;

    // Outer orbital tick
    svg.appendChild(
      el("line", {
        x1: (cx + cos * (innerR - 9)).toFixed(1),
        y1: (cy + sin * (innerR - 9)).toFixed(1),
        x2: (cx + cos * (innerR - (isWeek ? 2 : 5))).toFixed(1),
        y2: (cy + sin * (innerR - (isWeek ? 2 : 5))).toFixed(1),
        class: "ic-orrery-tick",
        ...(isWeek ? { "data-week": "" } : {}),
      })
    );

    const len = 6 + (day.value / maxVal) * (maxBar - 6);
    const g = el("g", {
      class: "ic-orrery-day",
      tabindex: "0",
      role: "button",
      "aria-label": `${day.date} ${day.label} ${day.tokens} tokens`,
      ...(isToday ? { "data-today": "" } : {}),
    });
    const bar = el("line", {
      x1: (cx + cos * innerR).toFixed(1),
      y1: (cy + sin * innerR).toFixed(1),
      x2: (cx + cos * (innerR + len)).toFixed(1),
      y2: (cy + sin * (innerR + len)).toFixed(1),
      class: "ic-orrery-bar",
    });
    bar.style.setProperty("--i", String(i));
    const hit = el("line", {
      x1: (cx + cos * (innerR - 10)).toFixed(1),
      y1: (cy + sin * (innerR - 10)).toFixed(1),
      x2: (cx + cos * (innerR + maxBar + 8)).toFixed(1),
      y2: (cy + sin * (innerR + maxBar + 8)).toFixed(1),
      class: "ic-orrery-hit",
    });
    g.appendChild(bar);
    g.appendChild(hit);

    const activate = () => {
      svg.querySelectorAll("[data-on]").forEach((n) => n.removeAttribute("data-on"));
      g.setAttribute("data-on", "");
      setCaptionParts([
        ["t", `${day.date} · `],
        ["b", day.label],
        ["t", ` · ${day.tokens} tokens`],
      ]);
    };
    g.addEventListener("pointerenter", activate);
    g.addEventListener("focus", activate);
    g.addEventListener("blur", defaultCap);
    g.addEventListener("click", () => {
      activate();
      onSelectDay?.(day, i);
    });
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate();
        onSelectDay?.(day, i);
      }
    });
    svg.appendChild(g);

    if (isToday) {
      svg.appendChild(
        el("circle", {
          cx: (cx + cos * (innerR + maxBar + 16)).toFixed(1),
          cy: (cy + sin * (innerR + maxBar + 16)).toFixed(1),
          r: 3.5,
          class: "ic-orrery-now",
        })
      );
    }
  });

  // Runway forecast dashed ray
  const endAngle = -Math.PI / 2 + (Math.min(runwayDays, 28) / 30) * Math.PI * 2;
  const endG = el("g", { class: "ic-orrery-end", ...(runwayDays <= 3 ? { "data-soon": "" } : {}) });
  endG.appendChild(
    el("line", {
      x1: (cx + Math.cos(endAngle) * (innerR - 12)).toFixed(1),
      y1: (cy + Math.sin(endAngle) * (innerR - 12)).toFixed(1),
      x2: (cx + Math.cos(endAngle) * (innerR + maxBar + 12)).toFixed(1),
      y2: (cy + Math.sin(endAngle) * (innerR + maxBar + 12)).toFixed(1),
    })
  );
  const label = el("text", {
    x: (cx + Math.cos(endAngle) * (innerR + maxBar + 22)).toFixed(1),
    y: (cy + Math.sin(endAngle) * (innerR + maxBar + 22) + 4).toFixed(1),
    "text-anchor": Math.cos(endAngle) >= 0 ? "start" : "end",
  });
  label.textContent = `${runwayDays}d`;
  endG.appendChild(label);
  svg.appendChild(endG);

  svg.addEventListener("pointerleave", () => {
    svg.querySelectorAll("[data-on]").forEach((n) => n.removeAttribute("data-on"));
    defaultCap();
  });

  const moonWrap = document.createElement("div");
  moonWrap.className = "ic-orrery-moon";
  moonWrap.appendChild(renderMoonGlyphSVG({ lit: moonLit, size: 78, waning: true }));

  container.appendChild(svg);
  container.appendChild(moonWrap);
  container.appendChild(caption);
}
