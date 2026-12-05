// One Egg, One Legendary Breakfast — procedural top-down food photo.
// Pure Node stdlib, no dependencies, no downloads. Pixel-by-pixel render.
// Deterministic: fixed-seed PRNG, no network, no clock.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const W = 1024, H = 1024;
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// ---- deterministic PRNG (mulberry32, fixed seed) ----
function mulberry32(a: number) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261206);

// ---- pixel buffer (RGB, opaque) ----
const buf = Buffer.alloc(W * H * 3);
type RGBA = [number, number, number, number];
function clamp(v: number, lo: number, hi: number) { return v < lo ? lo : v > hi ? hi : v; }
function mix(a: number, b: number, t: number) { return a + (b - a) * t; }
function mixc(c1: number[], c2: number[], t: number): number[] {
  return [mix(c1[0], c2[0], t), mix(c1[1], c2[1], t), mix(c1[2], c2[2], t)];
}
function setPx(x: number, y: number, r: number, g: number, b: number, a = 255) {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const i = (y * W + x) * 3;
  if (a >= 255) { buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; return; }
  const s = a / 255, d = 1 - s;
  buf[i] = Math.round(r * s + buf[i] * d);
  buf[i + 1] = Math.round(g * s + buf[i + 1] * d);
  buf[i + 2] = Math.round(b * s + buf[i + 2] * d);
}
// deterministic coordinate hash for speckle noise (0..1)
function hash2(x: number, y: number) {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

// ---- shape painters (with soft anti-aliased edges) ----
type Painter = (x: number, y: number, t: number) => RGBA | null;

// ellipse, optional rotation (radians), t = 0 center .. 1 edge
function paintEllipse(cx: number, cy: number, rx: number, ry: number, paint: Painter, rot = 0) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const R = Math.max(rx, ry) + 3;
  const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(W - 1, Math.ceil(cx + R));
  const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(H - 1, Math.ceil(cy + R));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy;
      const lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos;
      const t = Math.sqrt((lx / rx) ** 2 + (ly / ry) ** 2);
      if (t > 1.02) continue;
      const cov = clamp((1.02 - t) / 0.025, 0, 1);
      const c = paint(x, y, t);
      if (c) setPx(x, y, c[0], c[1], c[2], Math.round(c[3] * cov));
    }
  }
}
function disc(cx: number, cy: number, rad: number, r: number, g: number, b: number, a = 255) {
  paintEllipse(cx, cy, rad, rad, () => [r, g, b, a]);
}

// organic blob: radius modulated by harmonics, t = 0 center .. 1 edge
function paintBlob(cx: number, cy: number, rx: number, ry: number,
  harmonics: [number, number, number][], paint: Painter) {
  const R = Math.max(rx, ry) * 1.15 + 3;
  const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(W - 1, Math.ceil(cx + R));
  const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(H - 1, Math.ceil(cy + R));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 1.15) continue;
      const th = Math.atan2(dy, dx);
      let mod = 1;
      for (const [amp, n, ph] of harmonics) mod += amp * Math.sin(n * th + ph);
      const t = dist / mod;
      if (t > 1.02) continue;
      const cov = clamp((1.02 - t) / 0.03, 0, 1);
      const c = paint(x, y, t);
      if (c) setPx(x, y, c[0], c[1], c[2], Math.round(c[3] * cov));
    }
  }
}

// rounded rectangle via SDF, optional rotation; paint gets (x, y, d) with d = signed distance (px, <0 inside)
function paintRoundRect(cx: number, cy: number, w: number, h: number, rad: number, rot: number,
  paint: (x: number, y: number, d: number) => RGBA | null) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const R = Math.hypot(w, h) / 2 + 4;
  const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(W - 1, Math.ceil(cx + R));
  const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(H - 1, Math.ceil(cy + R));
  const hx = w / 2 - rad, hy = h / 2 - rad;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy;
      const lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos;
      const qx = Math.abs(lx) - hx, qy = Math.abs(ly) - hy;
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
      const d = Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - rad;
      if (d > 3) continue;
      const cov = clamp((1.5 - d) / 3, 0, 1);
      const c = paint(x, y, d);
      if (c) setPx(x, y, c[0], c[1], c[2], Math.round(c[3] * cov));
    }
  }
}

function distSeg(px: number, py: number, x0: number, y0: number, x1: number, y1: number) {
  const dx = x1 - x0, dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x0) * dx + (py - y0) * dy) / len2;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}
function thickLine(x0: number, y0: number, x1: number, y1: number, w: number, r: number, g: number, b: number, a = 255) {
  const x0i = Math.max(0, Math.floor(Math.min(x0, x1) - w)), x1i = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + w));
  const y0i = Math.max(0, Math.floor(Math.min(y0, y1) - w)), y1i = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + w));
  const hw = w / 2;
  for (let y = y0i; y <= y1i; y++)
    for (let x = x0i; x <= x1i; x++)
      if (distSeg(x, y, x0, y0, x1, y1) <= hw) setPx(x, y, r, g, b, a);
}
function rect(x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number, a = 255) {
  for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++)
    for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) setPx(x, y, r, g, b, a);
}
// lens-shaped leaf: intersection of two circles
function leaf(cx: number, cy: number, len: number, wid: number, angle: number,
  c1: number[], c2: number[]) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const R = len / 2 + 4;
  const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(W - 1, Math.ceil(cx + R));
  const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(H - 1, Math.ceil(cy + R));
  const off = len * 0.42;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy;
      const lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos;
      const r = len * 0.62;
      const d1 = Math.hypot(lx + off, ly), d2 = Math.hypot(lx - off, ly);
      if (d1 > r || d2 > r) continue;
      const t = Math.abs(ly) / (wid / 2);
      const col = mixc(c1, c2, clamp(t, 0, 1));
      setPx(x, y, Math.round(col[0]), Math.round(col[1]), Math.round(col[2]), 255);
    }
  }
  // center vein
  const vx = Math.cos(angle) * len * 0.42, vy = Math.sin(angle) * len * 0.42;
  thickLine(cx - vx, cy - vy, cx + vx, cy + vy, 2.5, 214, 232, 190, 200);
}

// ---- 5x7 bitmap font (for the small caption) ----
const FONT: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '·': ['00000', '00000', '00000', '01100', '01100', '00000', '00000'],
  '-': ['00000', '00000', '00000', '01110', '00000', '00000', '00000'],
};
function drawText(text: string, cx: number, y: number, scale: number, r: number, g: number, b: number, a = 255) {
  const cw = 6 * scale, total = text.length * cw - scale;
  let x = Math.round(cx - total / 2);
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT[' '];
    for (let row = 0; row < 7; row++)
      for (let col = 0; col < 5; col++)
        if (glyph[row][col] === '1')
          rect(x + col * scale, y + row * scale, x + (col + 1) * scale - 1, y + (row + 1) * scale - 1, r, g, b, a);
    x += cw;
  }
}

// ================= SCENE =================
// ---- background: warm linen tablecloth, soft radial light ----
for (let y = 0; y < H; y++) {
  const t = y / H;
  const r = Math.round(mix(247, 232, t)), g = Math.round(mix(234, 211, t)), b = Math.round(mix(210, 172, t));
  for (let x = 0; x < W; x++) setPx(x, y, r, g, b, 255);
}
// warm glow behind the plate
paintEllipse(512, 520, 470, 470, (_x, _y, t) => [255, 244, 214, Math.round(46 * (1 - t))]);
// linen speckle
for (let i = 0; i < 2600; i++) {
  const x = Math.floor(rand() * W), y = Math.floor(rand() * H);
  const v = rand();
  if (v < 0.5) setPx(x, y, 120, 95, 60, 14);
  else setPx(x, y, 255, 250, 235, 16);
}
// faint woven lines
for (let y = 0; y < H; y += 7) for (let x = 0; x < W; x += 3) setPx(x, y, 150, 120, 80, 8);
for (let x = 0; x < W; x += 7) for (let y = 0; y < H; y += 3) setPx(x, y, 150, 120, 80, 8);

// ---- sage napkin peeking from bottom-left corner (small, folded) ----
for (let y = 930; y < H; y++) {
  for (let x = 0; x < 130 - (y - 930) * 0.7; x++) {
    const edge = (130 - (y - 930) * 0.7) - x;
    if (edge < 3) continue;
    const shade = 168 + Math.round(hash2(x, y) * 14);
    setPx(x, y, shade - 8, shade + 16, shade - 14, 255);
  }
}
thickLine(0, 930, 130, 1024, 3, 140, 158, 128, 160);
thickLine(0, 962, 96, 1024, 2, 150, 168, 138, 140);

// ---- soft shadow under the plate ----
paintEllipse(522, 534, 418, 408, (_x, _y, t) => [96, 66, 38, Math.round(52 * (1 - t) * (1 - t))]);

// ---- ceramic plate ----
disc(512, 520, 400, 216, 202, 178);                    // outer rim shade
disc(512, 520, 388, 244, 237, 224);                    // rim
disc(512, 520, 366, 63, 111, 181);                     // blue pinstripe ring
disc(512, 520, 358, 244, 237, 224);                    // rim inner
disc(512, 520, 342, 232, 222, 200);                    // well shadow ring
disc(512, 520, 336, 251, 246, 236);                    // well
paintEllipse(380, 380, 200, 110, (_x, _y, t) => [255, 255, 255, Math.round(70 * (1 - t))], -0.5); // rim light

// ---- toast shadow + toast (rotated -7 deg) ----
const TOAST_ROT = -0.12;
paintRoundRect(514, 556, 596, 436, 46, TOAST_ROT, () => [120, 76, 34, 78]); // shadow
paintRoundRect(505, 545, 590, 430, 44, TOAST_ROT, (x, y, d) => {
  // crust band (outer ~26px) vs crumb
  const t = clamp((-d) / 260, 0, 1); // 0 at edge -> 1 deep inside
  let col: number[];
  if (d > -26) {
    // crust: deep golden brown, darker at the very edge
    const e = clamp((-d) / 26, 0, 1);
    col = mixc([122, 66, 22], [176, 106, 40], e);
  } else {
    // crumb: warm golden, lighter toward center, with toast blotches
    const blotch = 0.5 + 0.5 * Math.sin(x * 0.021 + y * 0.017) * Math.sin(x * 0.013 - y * 0.029);
    col = mixc([224, 168, 84], [240, 196, 118], clamp(t * 0.8 + blotch * 0.35, 0, 1));
  }
  // fine toast speckle
  const n = hash2(x, y);
  if (n > 0.985 && d < -26) col = mixc(col, [150, 96, 38], 0.55);
  else if (n > 0.992) col = mixc(col, [96, 52, 18], 0.5);
  return [Math.round(col[0]), Math.round(col[1]), Math.round(col[2]), 255];
});
// butter gloss patches on the crumb
paintEllipse(430, 470, 90, 46, (_x, _y, t) => [255, 226, 140, Math.round(46 * (1 - t))], -0.3);
paintEllipse(620, 620, 80, 40, (_x, _y, t) => [255, 226, 140, Math.round(40 * (1 - t))], 0.4);

// ---- tomato slices on the toast corners ----
function tomato(cx: number, cy: number, r: number) {
  disc(cx, cy, r, 196, 52, 26);
  disc(cx, cy, r - 5, 214, 74, 38);
  // flesh
  paintEllipse(cx, cy, r - 12, r - 12, (_x, _y, t) => {
    const c = mixc([238, 96, 58], [226, 62, 36], t);
    return [Math.round(c[0]), Math.round(c[1]), Math.round(c[2]), 255];
  });
  // segments
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.35;
    thickLine(cx, cy, cx + Math.cos(a) * (r - 16), cy + Math.sin(a) * (r - 16), 4, 240, 130, 92, 150);
  }
  // seeds
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.35 + Math.PI / 6;
    const sx = cx + Math.cos(a) * (r * 0.45), sy = cy + Math.sin(a) * (r * 0.45);
    paintEllipse(sx, sy, 7, 4.5, () => [250, 214, 160, 235], a);
  }
  // gloss
  paintEllipse(cx - r * 0.3, cy - r * 0.35, r * 0.42, r * 0.2, (_x, _y, t) => [255, 190, 160, Math.round(90 * (1 - t))], -0.5);
}
tomato(330, 690, 66);
tomato(688, 682, 58);

// ---- basil leaves (drawn after the egg so they garnish its edge) ----
// (positions set below, after the yolk)

// ---- sunny-side-up egg: white blob + glossy yolk ----
paintBlob(505, 500, 208, 168,
  [[0.045, 3, 0.7], [0.03, 5, 2.1], [0.05, 2, 4.0], [0.025, 7, 1.2]],
  (x, y, t) => {
    // white: warm near the yolk, cooler toward the edge; thin translucent rim
    const warm = clamp(1 - t * 1.4, 0, 1);
    let col = mixc([253, 250, 240], [255, 253, 246], warm * 0.6);
    // faint golden halo right around the yolk
    const dy = Math.hypot(x - 512, y - 488);
    if (dy < 130) col = mixc(col, [255, 240, 200], clamp((130 - dy) / 130, 0, 1) * 0.35);
    // crispy golden fried rim at the very edge of the white
    if (t > 0.93) col = mixc(col, [224, 178, 106], clamp((t - 0.93) / 0.07, 0, 1) * 0.85);
    const a = t > 0.94 ? Math.round(255 - (t - 0.94) / 0.06 * 70) : 255;
    return [Math.round(col[0]), Math.round(col[1]), Math.round(col[2]), a];
  });
// egg-white gloss patches + tiny bubbles
paintEllipse(420, 430, 52, 22, (_x, _y, t) => [255, 255, 255, Math.round(70 * (1 - t))], -0.4);
paintEllipse(610, 560, 44, 18, (_x, _y, t) => [255, 255, 255, Math.round(55 * (1 - t))], 0.3);
for (let i = 0; i < 14; i++) {
  const a = rand() * Math.PI * 2, rr = 130 + rand() * 60;
  disc(505 + Math.cos(a) * rr * 1.05, 500 + Math.sin(a) * rr * 0.85, 2.5 + rand() * 2.5, 255, 255, 255, 110);
}

// ---- yolk: big glossy dome ----
paintEllipse(512, 488, 94, 92, (_x, _y, t) => {
  let col: number[];
  if (t < 0.55) col = mixc([255, 201, 63], [255, 176, 32], t / 0.55);
  else if (t < 0.9) col = mixc([255, 176, 32], [240, 140, 12], (t - 0.55) / 0.35);
  else col = mixc([240, 140, 12], [214, 110, 6], (t - 0.9) / 0.1);
  // dome shading: darker at the bottom edge
  const dy = (_y - 488) / 92;
  if (dy > 0.4) col = mixc(col, [200, 100, 4], (dy - 0.4) * 0.5);
  return [Math.round(col[0]), Math.round(col[1]), Math.round(col[2]), 255];
});
// yolk specular highlight (the money gloss)
paintEllipse(478, 452, 30, 17, (_x, _y, t) => [255, 244, 214, Math.round(215 * (1 - t))], -0.45);
paintEllipse(486, 460, 12, 7, (_x, _y, t) => [255, 255, 255, Math.round(230 * (1 - t))], -0.45);
// thin oil glisten arc under the yolk
paintEllipse(512, 500, 104, 96, (_x, _y, t) => {
  if (t < 0.93 || t > 0.985) return null;
  const dy = (_y - 488) / 92;
  return dy > 0 ? [255, 214, 120, 110] : null;
});

// ---- basil leaves garnishing the egg's edge (on top of the white) ----
leaf(660, 392, 92, 52, -0.7, [34, 110, 52], [58, 148, 74]);
leaf(368, 600, 82, 46, 0.9, [34, 110, 52], [58, 148, 74]);
leaf(712, 552, 72, 42, 2.4, [30, 100, 48], [52, 138, 68]);

// ---- butter pat melting on the toast corner (visible, on top) ----
paintRoundRect(724, 392, 52, 36, 8, -0.25, () => [255, 232, 150, 255]);
paintRoundRect(724, 392, 52, 36, 8, -0.25, (_x, _y, d) => d > -6 ? [255, 244, 190, 255] : null);
paintEllipse(732, 414, 26, 9, (_x, _y, t) => [255, 226, 130, Math.round(200 * (1 - t))]); // melt drip

// ---- seasoning: cracked pepper, chilli flakes, salt ----
for (let i = 0; i < 46; i++) {
  const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * 185;
  const x = 505 + Math.cos(a) * rr * 1.05, y = 500 + Math.sin(a) * rr * 0.85;
  const d = Math.hypot(x - 512, y - 488);
  if (d < 100) continue; // keep the yolk clean
  disc(x, y, 1.6 + rand() * 1.6, 52, 38, 28, 235);
}
for (let i = 0; i < 18; i++) {
  const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * 175;
  const x = 505 + Math.cos(a) * rr * 1.05, y = 500 + Math.sin(a) * rr * 0.85;
  const d = Math.hypot(x - 512, y - 488);
  if (d < 102) continue;
  paintEllipse(x, y, 3.5 + rand() * 2, 2 + rand() * 1.5, () => [198, 52, 22, 240], rand() * Math.PI);
}
for (let i = 0; i < 22; i++) {
  const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * 180;
  const x = 505 + Math.cos(a) * rr * 1.05, y = 500 + Math.sin(a) * rr * 0.85;
  const d = Math.hypot(x - 512, y - 488);
  if (d < 102) continue;
  disc(x, y, 1.4 + rand() * 1.2, 255, 255, 255, 225);
}
// a few flakes on the toast too
for (let i = 0; i < 12; i++) {
  const x = 260 + rand() * 480, y = 360 + rand() * 330;
  disc(x, y, 1.5 + rand() * 1.5, 52, 38, 28, 200);
}

// ---- steam: thin wisps rising off the hot egg (stronger, taller) ----
for (const sx of [420, 486, 552, 610]) {
  for (let y = 360; y > 100; y -= 5) {
    const t = (360 - y) / 260;
    const cx = sx + Math.sin(y / 48 + sx) * (12 + t * 32);
    const alpha = Math.round(44 * (1 - t) + 8);
    disc(cx, y, 13 + t * 17, 255, 250, 244, alpha);
  }
}

// ---- fork, right of the plate ----
paintEllipse(948, 556, 16, 168, (_x, _y, t) => [150, 156, 164, Math.round(70 * (1 - t))]); // fork shadow
rect(938, 470, 958, 700, 178, 184, 192);                       // handle
paintEllipse(948, 700, 11, 11, () => [178, 184, 192, 255]);    // handle end
rect(942, 430, 954, 472, 168, 174, 182);                       // neck
for (let k = 0; k < 4; k++) rect(930 + k * 10, 372, 936 + k * 10, 436, 188, 194, 202); // tines
rect(928, 430, 968, 438, 168, 174, 182);                       // tine base
rect(940, 470, 943, 700, 205, 211, 218);                       // handle highlight

// ---- caption ----
drawText('ONE EGG · ONE LEGENDARY BREAKFAST', 512, 952, 2, 107, 74, 42, 235);

// ---- vignette + warm top light ----
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - 512, y - 512) / 724;
    if (d > 0.72) {
      const f = (d - 0.72) * 0.5;
      const i = (y * W + x) * 3;
      buf[i] = Math.round(buf[i] * (1 - f));
      buf[i + 1] = Math.round(buf[i + 1] * (1 - f));
      buf[i + 2] = Math.round(buf[i + 2] * (1 - f));
    }
  }
}
paintEllipse(360, 300, 420, 300, (_x, _y, t) => [255, 246, 220, Math.round(22 * (1 - t))]);

// ================= PNG ENCODE (RGB, filter-0 rows, zlib) =================
const crcTable: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c >>> 0;
}
function crc32(b: Buffer) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  buf.copy(raw, y * (1 + W * 3) + 1, y * W * 3, (y + 1) * W * 3);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, 'entry.png');
fs.writeFileSync(outPath, png);

// ---- validate gate: PNG 1024x1024, <= 1 MiB ----
const stat = fs.statSync(outPath);
const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
if (w !== 1024 || h !== 1024) { console.error(`BAD DIMENSIONS ${w}x${h}`); process.exit(1); }
if (stat.size > 1048576) { console.error(`TOO BIG ${stat.size} bytes`); process.exit(1); }
const sha = crypto.createHash('sha256').update(png).digest('hex');
console.log(`wrote ${outPath} ${stat.size} bytes ${w}x${h} sha256=${sha}`);
