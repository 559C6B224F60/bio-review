/**
 * Iroha / SelenAPI — Dual-Program WebGL2 Moonlit Torn-Dome Stage Renderer
 * Reverse-engineered from SelenAPI's production WebGL2 shader engine.
 * Features:
 *   - 256x256 R8 PRNG noise texture (LCG seed 0x6e60a2f7)
 *   - 2048x130 RGBA8 baked FBO (voronoi/FBM lighting + 19-seg breach polygon + rain LUT)
 *   - Procedural lunar maria, craters, earthshine & copper eclipse shading
 *   - Drifting 2-layer FBM clouds & twinkling stars behind the dome breach
 *   - Concentric staggered metal plate dome courses, brass tear facets & radial cracks
 *   - 242-strip instanced rain pass & volumetric dust-mote light shaft
 *   - Adaptive FPS loop: full / strips (30fps) / opening scissor (14fps) / sleep
 */

const DEFAULT_STAGE_PARAMS = {
  lit: 1,
  wax: -1,
  eclipse: 0,
  rain: 0,
  beam: 0,
  axis: 35,
  calm: 0,
  breach: 1.62,
};

export class StageAnchorRegistry {
  constructor() {
    this.anchors = new Set();
    this.listeners = new Set();
    this.overrides = {};
    this.order = 0;
    this.pendingFlash = 0;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    for (const fn of this.listeners) fn();
  }

  register(element, params = {}, priority = 0) {
    const entry = { element, params, priority, order: ++this.order };
    this.anchors.add(entry);
    this.notify();
    return {
      update: (nextParams) => {
        entry.params = { ...entry.params, ...nextParams };
        this.notify();
      },
      remove: () => {
        this.anchors.delete(entry);
        this.notify();
      },
    };
  }

  setOverrides(partial) {
    this.overrides = { ...this.overrides, ...partial };
    this.notify();
  }

  getOverride(key) {
    return this.overrides[key];
  }

  clearOverrides(keys) {
    const next = { ...this.overrides };
    for (const k of keys) delete next[k];
    this.overrides = next;
    this.notify();
  }

  triggerFlash(intensity = 0.65) {
    this.pendingFlash = Math.max(this.pendingFlash, intensity);
    this.notify();
  }

  consumeFlash() {
    const value = this.pendingFlash;
    this.pendingFlash = 0;
    return value;
  }

  resolveActiveAnchor(viewportWidth, viewportHeight) {
    let best = null;
    for (const entry of this.anchors) {
      if (!entry.element?.isConnected) continue;
      if (
        !best ||
        entry.priority > best.priority ||
        (entry.priority === best.priority && entry.order > best.order)
      ) {
        best = entry;
      }
    }
    if (best) {
      const rect = best.element.getBoundingClientRect();
      if (rect.width > 0) {
        return {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
          radius: rect.width / 2,
          params: { ...DEFAULT_STAGE_PARAMS, ...best.params, ...this.overrides },
        };
      }
    }
    // Default ambient dome placement (upper-right sky aperture)
    return {
      x: viewportWidth * 0.78,
      y: Math.min(viewportHeight * 0.28, 260),
      radius: Math.max(64, Math.min(viewportWidth, viewportHeight) * 0.13),
      params: { ...DEFAULT_STAGE_PARAMS, ...this.overrides },
    };
  }
}

export const defaultStageRegistry = new StageAnchorRegistry();

// Note: `#version 300 es` MUST be at line 1, character 0 with no leading whitespace.
const BAKE_VERT = `#version 300 es
void main(){
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2. - 1., 0., 1.);
}`;

const RAIN_LUT_GLSL = `
uniform highp sampler2D uMaterial;
float cellDirection(int id, int layer){
  vec3 bytes = texelFetch(uMaterial, ivec2(id + layer * 114, 129), 0).rgb;
  return dot(bytes, vec3(255./256., 255./65536., 255./16777216.));
}`;

const MAIN_VERT = `#version 300 es
precision highp float;
${RAIN_LUT_GLSL}
uniform vec2 uRes, uMoon, uAxis;
uniform float uRb, uRm, uBeam;
uniform bool uRainStrips;
void main(){
  if (!uRainStrips){
    vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(corner * 2. - 1., 0., 1.);
    return;
  }
  float end = float(gl_VertexID >> 1);
  float side = float((gl_VertexID & 1) * 2 - 1);
  float reach = length(max(abs(uMoon), abs(uRes - uMoon))) + 4.;
  vec2 p;
  int strip = gl_InstanceID;
  if (strip == 0){
    p = vec2(side, end * 2. - 1.) * (1.18 * uRb + 2.);
  } else {
    vec2 axis = uAxis;
    float start = max(0., (1.18 * uRb - uRm * .34 - 3.) / 1.2);
    float distanceAlong = mix(start, reach, end);
    float width = uRm * .34 + distanceAlong * .2 + 2.;
    if (strip == 1){
      if (uBeam <= .001) width = 0.;
    } else {
      int id = strip - 2;
      int layer = id < 46 ? 0 : id < 126 ? 1 : 2;
      id -= layer == 0 ? 0 : layer == 1 ? 46 : 126;
      float cells = 46. + 34. * float(layer);
      float h = cellDirection(id, layer);
      float angle = ((float(id) + .25 + .5 * h) / cells - .5) * 6.28318530718;
      axis = vec2(cos(angle), sin(angle));
      width = h < .34 ? 0. : 3. + distanceAlong * .004 * 6.28318530718 / cells;
    }
    p = axis * distanceAlong + vec2(-axis.y, axis.x) * (side * width);
  }
  gl_Position = vec4((uMoon + p) / uRes * 2. - 1., 0., 1.);
}`;

const COMMON_FRAG = `
precision highp float;
out vec4 outColor;

uniform vec2  uRes;
uniform float uTime;
uniform vec2  uMoon;
uniform float uRm;
uniform float uRb;
uniform float uOpen;
uniform float uLit;
uniform float uWax;
uniform float uEclipse;
uniform float uRain;
uniform float uBeam;
uniform vec2  uAxis;
uniform float uCalm;
uniform vec2  uPar;
uniform float uFlash;
uniform float uScale;
uniform float uPlate;
uniform float uReach;
uniform sampler2D uNoise;

#define TAU 6.28318530718

float fall(float a, float b, float x){ return 1. - smoothstep(b, a, x); }
float hash11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2  hash22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
mat2  rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

float vnoise(vec2 x){
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3. - 2. * f);
  return texture(uNoise, (i + f + .5) / 256.).r;
}
float fbm(vec2 p){
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = rot(.62) * p * 2.03 + 17.3; a *= .5; }
  return s / .9375;
}
float fbm3(vec2 p){
  float a = .5, s = 0.;
  for (int i = 0; i < 3; i++){ s += a * vnoise(p); p = rot(.62) * p * 2.03 + 17.3; a *= .5; }
  return s / .875;
}
float ring(float a, float f, float s){ return vnoise(vec2(cos(a), sin(a)) * f + s); }

const float SEGS = 19.;
float vertexR(float i){
  float a = i / SEGS * TAU;
  return .78 + .26 * hash11(i * 4.7 + 2.9) + .2 * (ring(a, 1.2, 6.1) - .5);
}
float breach(float a, out float seg){
  float t = a / TAU * SEGS;
  float i0 = floor(t), f = t - i0;
  float ia = mod(i0, SEGS), ib = mod(i0 + 1., SEGS);
  float r1 = vertexR(ia), r2 = vertexR(ib), d = TAU / SEGS;
  float rb = r1 * r2 * sin(d) / (r1 * sin(f * d) + r2 * sin((1. - f) * d));
  rb += (ring(a, 15., 4.) - .5) * .04 + (ring(a, 41., 8.) - .5) * .016;
  seg = ia;
  float g = a / TAU * 43.;
  float gi = mod(floor(g), 43.);
  float gf = abs(fract(g) - .5);
  rb -= fall(.07, 0., gf) * step(.82, hash11(gi + 5.1)) * (.05 + .18 * hash11(gi * 2.3 + 1.));
  return rb;
}`;

const BAKE_FRAG = `#version 300 es
${COMMON_FRAG}
void main(){
  if (gl_FragCoord.y > 129.){
    float x = floor(gl_FragCoord.x);
    float h = hash11(mod(x, 114.) * 3.67 + floor(x / 114.) * 3.9);
    outColor = vec4(floor(fract(h * vec3(1., 256., 65536.)) * 256.) / 255., 1.);
    return;
  }
  if (gl_FragCoord.y > 128.){
    float seg;
    float rb = breach((gl_FragCoord.x / 2048. - .5) * TAU, seg);
    float v = rb * .5 * 255.;
    outColor = vec4(floor(v) / 255., fract(v), 0., 1.);
    return;
  }
  vec2 uv = gl_FragCoord.xy / vec2(2048., 128.);
  vec2 p = uv * vec2(uRes.x / uRes.y, 1.);
  float gA = fbm3(p * 1.4 + 3.);
  float gB = fbm3(p * 3.1 - 7.);
  float low = fall(.75, -.1, uv.y);
  float lamp = (.008 + .034 * gA * gA + .016 * gB) * (.25 + .75 * low);
  float haze = .012 + .034 * gB * gB + .014 * gA;
  float vig = fall(1.25, .3, length((uv - .5) * vec2(1.1, 1.)));
  outColor = vec4(lamp * 16., haze * 16., vig, 1.);
}`;

const MAIN_FRAG = `#version 300 es
${COMMON_FRAG}
${RAIN_LUT_GLSL}

vec4 moon(vec2 q, float px){
  float r = length(q);
  if (r > 1.05) return vec4(0.);
  float disc = fall(1., 1. - px * 1.6, r);
  float z = sqrt(max(0., 1. - r * r));
  vec2 uv = rot(-.5) * (q / (1. + z * .62));
  float seas = smoothstep(.38, .60, fbm(uv * 1.35 + vec2(7.3, 1.9)));
  float rough = fbm(uv * 3.6 + 3.1);
  float grain = vnoise(uv * 22. + 9.);
  float pits = 0.;
  for (int k = 0; k < 2; k++){
    float sc = k == 0 ? 4.6 : 10.5;
    vec2 g = uv * sc + float(k) * 17.3;
    vec2 id = floor(g), f = fract(g);
    vec2 c = hash22(id) * .5 + .25;
    float rad = .13 + .2 * hash21(id + 3.7);
    float d = length(f - c) / rad;
    float on = step(.6, hash21(id + 9.1));
    pits += on * (fall(.2, 0., abs(d - .92)) * .07 - fall(.9, .3, d) * .055);
  }
  float alb = .93 + .24 * (rough - .5) - .40 * seas + .07 * (grain - .5) + pits * 1.3;
  vec3 col = mix(vec3(.62, .70, .88), vec3(1., .99, .96), clamp(alb, 0., 1.)) * (.5 + .62 * alb);
  col *= mix(.72, 1., pow(z, .4));
  vec3 copper = col * vec3(.62, .25, .15) * (.5 + .5 * smoothstep(-1., 1., q.x * .8 + q.y * .5));
  col = mix(col, copper, uEclipse);
  return vec4(col, disc);
}

float moonLit(vec2 q){
  float r = length(q);
  float z = sqrt(max(0., 1. - r * r));
  float ang = acos(clamp(2. * uLit - 1., -1., 1.));
  vec3 L = vec3(sin(ang) * uWax, .1 * sin(ang), cos(ang));
  return smoothstep(-.07, .13, dot(normalize(vec3(q, z)), normalize(L)));
}

float rain(float r, float a, float t){
  float lr = log(r + .06);
  float acc = 0.;
  for (int i = 0; i < 3; i++){
    float fi = float(i);
    float cells = 46. + fi * 34.;
    float ca = a * cells;
    float id = mod(floor(ca), cells);
    float h3 = cellDirection(int(id), i);
    float cellPx = TAU * r * uRm / cells;
    float wf = clamp((.7 + .5 * h3) / max(cellPx, 1e-3), .003, .5);
    float across = abs(fract(ca) - .25 - .5 * h3);
    if (h3 < .34 || across >= wf) continue;
    float h = hash11(id * 1.37 + fi * 13.1);
    float h2 = hash11(id * 2.11 + fi * 7.3);
    float ph = fract(lr * (2. + 2.4 * h) - t * (.5 + .7 * h2) + h * 9.);
    float len = .12 + .15 * h2;
    float streak = smoothstep(1. - len, 1. - len * .12, ph) * fall(1., 1. - len * .08, ph);
    acc += streak * fall(wf, 0., across) * (.4 + .6 * h);
  }
  return acc;
}

float stars(vec2 p){
  float s = 0.;
  for (int i = 0; i < 2; i++){
    float sc = 26. + float(i) * 23.;
    vec2 g = p / sc + float(i) * 11.3;
    vec2 id = floor(g);
    float h = hash21(id + 7.);
    vec2 d = fract(g) - .15 - hash22(id) * .7;
    s += fall(.06 + .04 * h, 0., length(d)) * step(.55, h) * (.55 + .45 * sin(uTime * (.8 + h * 2.) + h * 40.)) * (.4 + .6 * h);
  }
  return s;
}

void main(){
  vec2 frag = gl_FragCoord.xy;
  vec2 p = frag - uMoon;
  vec2 q = p / uRm;
  float r = length(q);
  float a = atan(q.y, q.x);
  float px = 1. / uRm;

  vec3 moonLight = vec3(.72, .83, 1.);
  vec3 lamp = vec3(1., .74, .46);
  float amount = (.2 + .8 * uLit) * (1. - .55 * uEclipse);

  float seg;
  float rbScale = uRb / uRm * uOpen;
  float rb;
  bool nearCut = r <= 1.18 * rbScale + 1.56 + 2. * px;
  if (nearCut){
    rb = breach(a, seg);
  } else {
    vec2 packedRadius = texture(uMaterial, vec2(a / TAU + .5, (128. + .5) / 130.)).rg;
    rb = 2. * dot(packedRadius, vec2(1., 1./255.));
    seg = 0.;
  }
  rb *= rbScale;
  vec2 uv = frag / uRes;
  vec2 lightUV = clamp(uv * vec2(2048., 128.), vec2(.5), vec2(2048.-.5, 128.-.5));
  vec3 lighting = texture(uMaterial, lightUV / vec2(2048., 130.)).rgb;
  float aa = px * 1.5;
  float wall = smoothstep(rb - aa, rb + aa, r);
  vec3 col = vec3(0.);

  if (wall < .999){
    col = vec3(.012, .018, .040) + vec3(.13, .19, .34) * exp(-r * .95) * amount;
    vec2 qs = (p - uPar) / uRm;
    float rs = length(qs);
    float halo = exp(-max(rs - 1., 0.) * 3.2) * .5 + exp(-max(rs - 1., 0.) * .95) * .2;
    col += moonLight * halo * amount;
    col += vec3(.9, .28, .14) * exp(-max(rs - 1., 0.) * 2.2) * .22 * uEclipse;
    if (rs < 1.){
      vec4 m = moon(qs, px);
      vec3 face = mix(m.rgb * .045 + vec3(.012, .017, .034), m.rgb, moonLit(qs));
      col = mix(col, face, m.a);
    }
    vec2 cq = (p - uPar * .6) / uRm * .5 + 4.;
    float c1 = fbm(cq * 1.15 + vec2(uTime * .011, uTime * .004));
    float c2 = fbm(cq * 2.8 + vec2(-uTime * .017, uTime * .006) + c1 * 1.3);
    float cover = smoothstep(.40, .80, c1 * .62 + c2 * .5) * mix(.42, 1., smoothstep(.3, 1.7, r));
    vec3 cloud = vec3(.016, .022, .044) + moonLight * amount * exp(-r * .7) * (.1 + .66 * pow(1. - cover, 2.));
    col = mix(col, cloud, cover * .88);
    col += vec3(.8, .86, 1.) * stars(frag / uScale) * (1. - cover) * (1. - fall(1.25, .95, rs)) * .8;
  }

  if (wall > .001){
    float edge = r - rb;
    float spill = exp(-max(edge, 0.) * uRm / uReach);
    float brush = vnoise(vec2(a * 58., r * 2.)) * .55 + vnoise(vec2(a * 8., r * 13.)) * .45;

    float band = r * uRm / uPlate + .2;
    float course = floor(band);
    float ringSeam = fall(1.6 * px, 0., abs(fract(band) - .5) - (.5 - 1.2 * px));
    float per = 9. + course * 5.;
    float pa = (a / TAU + .5) * per + course * .37;
    float plate = hash21(vec2(mod(floor(pa), per), course));
    float cellPx = TAU * r * uRm / per;
    float crossSeam = fall(1.4 / cellPx, 0., abs(fract(pa) - .5) - (.5 - 1.2 / cellPx));
    float seam = max(ringSeam, crossSeam);
    float tone = (plate - .5) * (.14 + .86 * spill);

    float plateTone = (plate - .5) * (.42 + .58 * spill);
    vec3 dcol = vec3(.026, .031, .046) * (.74 + .46 * brush + .9 * plateTone);
    dcol *= 1. - .55 * seam * (.4 + .6 * spill);
    dcol += vec3(.50, .62, .90) * seam * .012;
    dcol += moonLight * amount * spill * (.07 + .06 * brush + .08 * tone + .08 * seam);

    dcol += lamp * (lighting.r / 16.) * mix(1., .4, uCalm);
    dcol += vec3(.30, .42, .80) * (lighting.g / 16.) * mix(1., .55, uCalm);

    if (nearCut){
      float th = .07 + .08 * hash11(seg * 3.3 + 8.);
      float cut = smoothstep(0., .006, edge) * fall(th, th * .12, edge);
      float facet = .3 + .7 * hash11(seg * 6.7 + 2.);
      float strata = .75 + .25 * sin(edge * 140. + seg * 3.) * ring(a, 40., 8.);
      vec3 brass = mix(vec3(.88, .78, .54), vec3(.72, .80, .96), .5);
      dcol += brass * cut * strata * facet * (.07 + .46 * amount);
      float rim = fall(.014, 0., abs(edge - .003)) * (.3 + .7 * facet);
      dcol += brass * rim * (.18 + .85 * amount);
      dcol *= 1. - .4 * fall(th * 2.8, th, edge) * smoothstep(th * .5, th, edge);

      float ca = a / TAU * 13. + ring(a, 2., r * 1.3) * .12;
      float ck = abs(fract(ca) - .5);
      float ci = mod(floor(ca), 13.);
      float cl = hash11(ci + 4.) * 1.4 + .15;
      float crack = fall(.007, 0., ck) * fall(cl, 0., edge) * step(0., edge) * step(.38, hash11(ci));
      dcol += moonLight * crack * .22 * amount;
    }

    vec3 ground = vec3(.030, .036, .056);
    float far = smoothstep(1.2, 5.5, edge) * uCalm;
    dcol = mix(dcol, mix(dcol, ground, .72), far);
    col = mix(col, dcol, wall);
  }

  if (uRain > .001 && r > .5){
    float rn = rain(r, a / TAU + .5, uTime) * uRain;
    float fade = smoothstep(.5, 1.5, r) * (.1 + .9 * exp(-r * .3));
    vec3 rainCol = mix(moonLight, lamp, smoothstep(2., 8., r) * .5);
    float k = rn * fade * mix(.5, 1., smoothstep(.35, 1., uScale));
    col += rainCol * k * (.3 + .3 * amount);
  }

  if (uBeam > .001){
    float along = dot(p, uAxis);
    float across = dot(p, vec2(-uAxis.y, uAxis.x));
    float w = uRm * .34 + max(along, 0.) * .2;
    if (along > uRm * .7 && abs(across) < w){
      float beam = fall(w, 0., abs(across)) * smoothstep(uRm * .7, uRm * 2.4, along) * exp(-along / (uRes.x * .55));
      float dust = .55 + .45 * fbm3(vec2(along * .004 - uTime * .03, across * .02));
      col += moonLight * .08 * amount * beam * dust * uBeam;
    }
  }

  col += moonLight * (.04 + .1 * (1. - wall)) * uFlash;
  col *= mix(.5, 1., lighting.b);
  if (max(max(col.r, col.g), col.b) > .74){
    vec3 over = max(col - .74, 0.);
    col = min(col, .74) + .26 * (1. - exp(-over * 3.2));
  }
  col += (hash21(floor(frag / uScale)) - .5) * .014;
  outColor = vec4(clamp(col, 0., 1.), 1.);
}`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn("[iroha-stage] Shader compile error:", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl, vertSrc, fragSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  if (vs && fs && prog) {
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
  }
  if (vs) gl.deleteShader(vs);
  if (fs) gl.deleteShader(fs);
  if (!prog || !gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    if (prog) console.warn("[iroha-stage] Program link error:", gl.getProgramInfoLog(prog));
    if (prog) gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function buildNoiseTexture(gl) {
  const data = new Uint8Array(256 * 256);
  let seed = 0x6e60a2f7;
  for (let i = 0; i < data.length; i++) {
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    data[i] = ((n ^ (n >>> 14)) >>> 0) & 255;
    seed = (seed + 0xb4ade7d4) | 0;
  }
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return tex;
}

/**
 * Mounts the WebGL2 Moonlit Torn-Dome Stage onto a `<canvas class="stage">`.
 * Returns `{ wake(), setStill(bool), destroy() }`.
 */
export function mountMoonlitDomeStage(canvas, { registry = defaultStageRegistry, still = false } = {}) {
  if (!canvas || typeof WebGL2RenderingContext === "undefined") {
    return { ok: false, wake() {}, setStill() {}, destroy() {} };
  }
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
    powerPreference: "default",
  });
  if (!gl) return { ok: false, wake() {}, setStill() {}, destroy() {} };

  let mainProg = null;
  let bakeProg = null;
  let noiseTex = null;
  let materialTex = null;
  let fbo = null;
  let uniforms = {};
  let bakeResLoc = null;

  const releaseGL = () => {
    try { gl.useProgram(null); } catch {}
    if (mainProg) gl.deleteProgram(mainProg);
    if (bakeProg) gl.deleteProgram(bakeProg);
    if (fbo) gl.deleteFramebuffer(fbo);
    if (noiseTex) gl.deleteTexture(noiseTex);
    if (materialTex) gl.deleteTexture(materialTex);
    mainProg = bakeProg = noiseTex = materialTex = fbo = null;
    uniforms = {};
    bakeResLoc = null;
  };

  const buildResources = () => {
    releaseGL();
    mainProg = createProgram(gl, MAIN_VERT, MAIN_FRAG);
    bakeProg = createProgram(gl, BAKE_VERT, BAKE_FRAG);
    gl.activeTexture(gl.TEXTURE0);
    noiseTex = buildNoiseTexture(gl);
    materialTex = gl.createTexture();
    fbo = gl.createFramebuffer();
    if (!mainProg || !bakeProg || !noiseTex || !materialTex || !fbo) {
      releaseGL();
      return false;
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, materialTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 2048, 130);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, materialTex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) {
      releaseGL();
      return false;
    }
    gl.useProgram(mainProg);
    const count = gl.getProgramParameter(mainProg, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(mainProg, i);
      if (info) uniforms[info.name] = gl.getUniformLocation(mainProg, info.name);
    }
    gl.uniform1i(uniforms.uNoise, 0);
    gl.uniform1i(uniforms.uMaterial, 1);
    bakeResLoc = gl.getUniformLocation(bakeProg, "uRes");
    return true;
  };

  if (!buildResources()) {
    return { ok: false, wake() {}, setStill() {}, destroy() {} };
  }

  const bake = (w, h) => {
    gl.useProgram(bakeProg);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, 2048, 130);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.DITHER);
    gl.uniform2f(bakeResLoc, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DITHER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(mainProg);
  };

  let cssW = 0;
  let cssH = 0;
  let scale = 1;
  let bakedW = 0;
  let bakedH = 0;
  let dirty = true;
  let disposed = false;
  let contextLost = false;
  let isStill = still;
  let state = null;
  let rafId = 0;
  let timerId = 0;
  let lastT = 0;
  let lastStrips = 0;
  let lastOpen = 0;
  let lastRain = 0;
  const startTime = performance.now();

  const FPS_OPENING = 1000 / 14;
  const FPS_STRIPS = 1000 / 30;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.round(rect.width * dpr));
    const ph = Math.max(1, Math.round(rect.height * dpr));
    if (cssW !== rect.width || cssH !== rect.height || scale !== dpr || canvas.width !== pw || canvas.height !== ph) {
      cssW = rect.width;
      cssH = rect.height;
      scale = dpr;
      canvas.width = pw;
      canvas.height = ph;
      dirty = true;
      wake();
    }
  };

  const draw = (s, tSec, mode) => {
    if (mode === "full") {
      if (bakedW !== canvas.width || bakedH !== canvas.height) {
        bake(canvas.width, canvas.height);
        bakedW = canvas.width;
        bakedH = canvas.height;
      }
      gl.uniform2f(uniforms.uRes, canvas.width, canvas.height);
      gl.uniform2f(uniforms.uMoon, s.x * scale, (cssH - s.y) * scale);
      gl.uniform1f(uniforms.uRm, Math.max(1, s.rm * scale));
      gl.uniform1f(uniforms.uRb, s.rm * s.breach * scale);
      gl.uniform1f(uniforms.uOpen, s.open);
      gl.uniform1f(uniforms.uLit, s.lit);
      gl.uniform1f(uniforms.uWax, s.wax);
      gl.uniform1f(uniforms.uEclipse, s.eclipse);
      gl.uniform1f(uniforms.uBeam, s.beam);
      const axisRad = (s.axis * Math.PI) / 180;
      gl.uniform2f(uniforms.uAxis, Math.cos(axisRad), -Math.sin(axisRad));
      gl.uniform1f(uniforms.uCalm, s.calm);
      gl.uniform2f(uniforms.uPar, 0, 0);
      gl.uniform1f(uniforms.uFlash, s.flash);
      gl.uniform1f(uniforms.uScale, scale);
      gl.uniform1f(uniforms.uPlate, Math.min(170, Math.max(112, cssH / 6.5)) * scale);
      gl.uniform1f(uniforms.uReach, Math.max(0.74 * s.rm, 96) * scale);
    }
    gl.uniform1f(uniforms.uTime, tSec);
    gl.uniform1f(uniforms.uRain, s.rain);

    if (mode === "opening") {
      const half = s.rm * s.breach * 1.18 + 2 / scale;
      const sx = Math.max(0, Math.floor((s.x - half) * scale));
      const sy = Math.max(0, Math.floor((cssH - s.y - half) * scale));
      const sw = Math.max(0, Math.min(canvas.width, Math.ceil((s.x + half) * scale)) - sx);
      const sh = Math.max(0, Math.min(canvas.height, Math.ceil((cssH - s.y + half) * scale)) - sy);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(sx, sy, sw, sh);
    } else {
      gl.disable(gl.SCISSOR_TEST);
    }

    const useStrips = mode === "strips";
    gl.uniform1i(uniforms.uRainStrips, useStrips ? 1 : 0);
    if (useStrips) {
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 242);
    } else {
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };

  const scheduleLater = (delayMs) => {
    clearTimeout(timerId);
    timerId = window.setTimeout(() => {
      timerId = 0;
      wake();
    }, Math.max(0, delayMs - 2));
  };

  const tick = (now) => {
    rafId = 0;
    if (disposed || contextLost || canvas.width === 0 || canvas.height === 0) return;
    if (document.visibilityState === "hidden") return;

    const dt = Math.min(0.1, lastT ? (now - lastT) / 1000 : 0.016);
    lastT = now;
    const anchor = registry.resolveActiveAnchor(cssW, cssH);
    let needsFull = dirty;

    if (!state) {
      const p = anchor.params;
      state = {
        x: anchor.x,
        y: anchor.y,
        rm: anchor.radius,
        open: isStill ? 1 : 0,
        flash: 0,
        lit: p.lit,
        wax: p.wax,
        eclipse: p.eclipse,
        rain: p.rain,
        beam: p.beam,
        axis: p.axis,
        calm: p.calm,
        breach: p.breach,
      };
      needsFull = true;
    }

    const smooth = (curr, target, k, eps) =>
      isStill || Math.abs(target - curr) < eps ? target : curr + (target - curr) * (1 - Math.exp(-dt * k));

    const track = (key, target, k, eps) => {
      const next = smooth(state[key], target, k, eps);
      if (next !== state[key]) needsFull = true;
      state[key] = next;
    };

    const p = anchor.params;
    track("x", anchor.x, 7, 0.2);
    track("y", anchor.y, 7, 0.2);
    track("rm", anchor.radius, 6, 0.2);
    track("open", 1, 2.8, 0.002);
    track("lit", p.lit, 2.6, 0.002);
    track("eclipse", p.eclipse, 2.2, 0.002);
    track("beam", p.beam, 2.2, 0.004);
    track("calm", p.calm, 2.4, 0.004);
    track("breach", p.breach, 4, 0.002);
    if (state.wax !== p.wax || state.axis !== p.axis) {
      state.wax = p.wax;
      state.axis = p.axis;
      needsFull = true;
    }
    state.rain = smooth(state.rain, isStill ? 0 : p.rain, 1.8, 0.004);

    const flashBoost = registry.consumeFlash();
    if (flashBoost > 0 && !isStill) state.flash = Math.max(state.flash, flashBoost);
    if (isStill) state.flash = 0;
    if (state.flash > 0.004) {
      state.flash *= Math.exp(-3.4 * dt);
      needsFull = true;
    } else if (state.flash !== 0) {
      state.flash = 0;
      needsFull = true;
    }

    const tSec = isStill ? 0 : (now - startTime) / 1000;
    const mode = needsFull
      ? "full"
      : isStill
        ? "sleep"
        : state.rain > 0.004 || state.rain !== lastRain
          ? "strips"
          : state.open >= 0.01
            ? "opening"
            : "sleep";

    if (mode === "full") {
      draw(state, tSec, "full");
      dirty = false;
      lastRain = state.rain;
      lastStrips = lastOpen = now;
      if (!isStill) rafId = requestAnimationFrame(tick);
      return;
    }
    if (mode === "strips") {
      if (now - lastStrips >= FPS_STRIPS - 1) {
        draw(state, tSec, "strips");
        lastRain = state.rain;
        lastStrips = lastOpen = now;
      }
      scheduleLater(FPS_STRIPS - (now - lastStrips));
      return;
    }
    if (mode === "opening") {
      if (now - lastOpen >= FPS_OPENING) {
        draw(state, tSec, "opening");
        lastOpen = now;
      }
      lastT = 0;
      scheduleLater(FPS_OPENING - (now - lastOpen));
    }
  };

  function wake() {
    if (disposed || contextLost || rafId) return;
    clearTimeout(timerId);
    timerId = 0;
    rafId = requestAnimationFrame(tick);
  }

  const onLost = (e) => {
    e.preventDefault();
    contextLost = true;
    cancelAnimationFrame(rafId);
    rafId = 0;
    clearTimeout(timerId);
  };
  const onRestored = () => {
    if (!buildResources()) {
      delete document.documentElement.dataset.stage;
      return;
    }
    contextLost = false;
    dirty = true;
    bakedW = bakedH = 0;
    document.documentElement.dataset.stage = "ready";
    wake();
  };
  const onVis = () => {
    if (document.visibilityState === "visible") {
      dirty = true;
      wake();
    } else {
      cancelAnimationFrame(rafId);
      rafId = 0;
      clearTimeout(timerId);
    }
  };

  const unsub = registry.subscribe(() => {
    dirty = true;
    wake();
  });
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  document.addEventListener("visibilitychange", onVis);

  document.documentElement.dataset.stage = "ready";
  resize();

  return {
    ok: true,
    wake: () => {
      dirty = true;
      wake();
    },
    setStill: (next) => {
      isStill = Boolean(next);
      dirty = true;
      wake();
    },
    destroy: () => {
      disposed = true;
      unsub();
      ro.disconnect();
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      document.removeEventListener("visibilitychange", onVis);
      delete document.documentElement.dataset.stage;
      releaseGL();
    },
  };
}
