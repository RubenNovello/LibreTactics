// Generates SVG + PNG previews of the three sport courts into docs/previews/.
// Usage: node scripts/generate-previews.mjs
// The geometry mirrors src/pitch2d.ts (regulation court sizes in meters).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'docs', 'previews');
mkdirSync(outDir, { recursive: true });

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

class Svg {
  constructor(w, h, bg) {
    this.w = w;
    this.h = h;
    this.parts = [`<rect width="${w}" height="${h}" fill="${bg}"/>`];
  }

  add(s) {
    this.parts.push(s);
    return this;
  }

  rect(x, y, w, h, fill, stroke, sw = 0.1) {
    return this.add(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"` +
        (stroke ? ` stroke="${stroke}" stroke-width="${sw}"` : '') +
        '/>'
    );
  }

  line(x1, y1, x2, y2, stroke, sw = 0.1, dash = '') {
    return this.add(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${sw}"` +
        (dash ? ` stroke-dasharray="${dash}"` : '') +
        ' stroke-linecap="round"/>'
    );
  }

  circle(cx, cy, r, fill, stroke, sw = 0.1) {
    return this.add(
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"` +
        (stroke ? ` stroke="${stroke}" stroke-width="${sw}"` : '') +
        '/>'
    );
  }

  path(d, stroke, sw = 0.1, dash = '') {
    return this.add(
      `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}"` +
        (dash ? ` stroke-dasharray="${dash}"` : '') +
        ' stroke-linecap="round"/>'
    );
  }

  player(cx, cy, r, color, label) {
    this.circle(cx, cy, r, color, 'rgba(0,0,0,0.55)', r * 0.1);
    if (label) {
      this.add(
        `<text x="${cx}" y="${cy}" fill="#ffffff" font-size="${r * 1.2}" font-family="system-ui, sans-serif" ` +
          `font-weight="bold" text-anchor="middle" dominant-baseline="central">${esc(label)}</text>`
      );
    }
    return this;
  }

  watermark(label) {
    this.add(
      `<text x="${this.w - 0.3}" y="${this.h - 0.35}" fill="rgba(255,255,255,0.7)" font-size="0.7" ` +
        `font-family="system-ui, sans-serif" text-anchor="end">${esc(label)}</text>`
    );
    return this;
  }

  toString() {
    const pxW = 660;
    const pxH = Math.round((pxW * this.h) / this.w);
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.w} ${this.h}" width="${pxW}" height="${pxH}">` +
      this.parts.join('') +
      '</svg>'
    );
  }
}

// ------------------------------------------------------------------ helpers

const sy = Math.sqrt(6.75 ** 2 - 0.675 ** 2); // 3pt arc straight-line offset (basketball)

// ----------------------------------------------------------------- football

function football() {
  const L = 105;
  const W = 68;
  const M = 4;
  const w = L + M * 2;
  const h = W + M * 2;
  const s = new Svg(w, h, '#0e3a24');
  const X = (x) => x + L / 2 + M;
  const Y = (y) => y + W / 2 + M;
  const white = '#ffffff';

  for (let i = 0; i < 14; i++) {
    s.rect(X(-L / 2 + (i * L) / 14), Y(-W / 2), L / 14 + 0.05, W, i % 2 === 0 ? '#2e7d3c' : '#287236');
  }
  s.rect(X(-L / 2), Y(-W / 2), L, W, 'none', white, 0.12);
  s.line(X(0), Y(-W / 2), X(0), Y(W / 2), white, 0.12);
  s.circle(X(0), Y(0), 9.15, 'none', white, 0.12);
  s.circle(X(0), Y(0), 0.15, white);

  for (const dir of [-1, 1]) {
    const gl = X((dir * L) / 2);
    const inward = -dir;
    const bx = (dir * L) / 2;
    s.rect(Math.min(X(bx), X(bx + inward * 16.5)), Y(-20.16), 16.5, 40.32, 'none', white, 0.12);
    s.rect(Math.min(X(bx), X(bx + inward * 5.5)), Y(-9.16), 5.5, 18.32, 'none', white, 0.12);
    s.circle(X(bx + inward * 11), Y(0), 0.15, white);
    const a = Math.acos(5.5 / 9.15);
    const sx = X(bx + inward * 11) + inward * 9.15 * Math.cos(a);
    const d =
      `M ${sx} ${Y(-9.15 * Math.sin(a))} ` +
      `A 9.15 9.15 0 0 ${dir < 0 ? 1 : 0} ${sx} ${Y(9.15 * Math.sin(a))}`;
    s.path(d, white, 0.12);
    s.rect(Math.min(gl, gl - dir * 2), Y(-3.66), 2, 7.32, 'rgba(255,255,255,0.85)', '#dddddd', 0.08);
    for (const cy of [-W / 2, W / 2]) {
      const a0 = dir < 0 ? (cy < 0 ? 0 : 90) : cy < 0 ? 270 : 180;
      const a1 = a0 + 90;
      s.path(
        `M ${X(bx) + Math.cos((a0 * Math.PI) / 180)} ${Y(cy) + Math.sin((a0 * Math.PI) / 180)} ` +
          `A 1 1 0 0 1 ${X(bx) + Math.cos((a1 * Math.PI) / 180)} ${Y(cy) + Math.sin((a1 * Math.PI) / 180)}`,
        white,
        0.12
      );
    }
  }

  s.player(X(-30), Y(-12), 1.1, '#e02020', '7');
  s.player(X(-38), Y(6), 1.1, '#e02020', '4');
  s.player(X(-22), Y(2), 1.1, '#e02020', '10');
  s.player(X(-10), Y(-6), 1.1, '#2064e0', '4');
  s.player(X(-14), Y(14), 1.1, '#2064e0', '8');
  s.circle(X(-26), Y(-4), 0.55, '#ffffff', '#222222', 0.08);
  s.line(X(-21), Y(2), X(-27), Y(-4), '#e02020', 0.3);
  s.watermark('LibreTactics \u00b7 football');
  return s;
}

// --------------------------------------------------------------- volleyball

function volleyball() {
  const L = 18;
  const W = 9;
  const M = 2;
  const w = L + M * 2;
  const h = W + M * 2;
  const s = new Svg(w, h, '#223a5e');
  const X = (x) => x + L / 2 + M;
  const Y = (y) => y + W / 2 + M;
  const white = '#ffffff';

  s.rect(X(-L / 2), Y(-W / 2), L, W, '#2f7fa3', white, 0.12);
  s.line(X(0), Y(-W / 2), X(0), Y(W / 2), white, 0.14);
  s.line(X(-3), Y(-W / 2), X(-3), Y(W / 2), white, 0.1);
  s.line(X(3), Y(-W / 2), X(3), Y(W / 2), white, 0.1);

  s.line(X(0), Y(-W / 2) - 0.7, X(0), Y(W / 2) + 0.7, '#555555', 0.22);
  s.circle(X(0), Y(-W / 2), 0.18, '#444444');
  s.circle(X(0), Y(W / 2), 0.18, '#444444');

  s.player(X(-6), Y(-1.5), 0.55, '#e02020', '1');
  s.player(X(-6), Y(1.5), 0.55, '#e02020', '2');
  s.player(X(-8), Y(0), 0.55, '#e02020', '3');
  s.player(X(6), Y(-1.5), 0.55, '#2064e0', '1');
  s.player(X(6), Y(1.5), 0.55, '#2064e0', '2');
  s.player(X(8), Y(0), 0.55, '#2064e0', '3');
  s.circle(X(-1.5), Y(0.8), 0.3, '#ffffff', '#222222', 0.06);
  s.line(X(-2.5), Y(0.4), X(-1.5), Y(0.8), '#e02020', 0.16);
  s.watermark('LibreTactics \u00b7 volleyball');
  return s;
}

// --------------------------------------------------------------- basketball

function basketball() {
  const L = 28;
  const W = 15;
  const M = 2.5;
  const w = L + M * 2;
  const h = W + M * 2;
  const s = new Svg(w, h, '#333a40');
  const X = (x) => x + L / 2 + M;
  const Y = (y) => y + W / 2 + M;
  const white = '#ffffff';
  const keyW = 4.9;
  const keyD = 5.8;
  const threeR = 6.75;

  s.rect(X(-L / 2), Y(-W / 2), L, W, '#b5722f', white, 0.12);
  s.line(X(0), Y(-W / 2), X(0), Y(W / 2), white, 0.12);
  s.circle(X(0), Y(0), 1.8, 'none', white, 0.12);

  for (const dir of [-1, 1]) {
    const bx = (dir * L) / 2;
    const inward = -dir;
    s.rect(Math.min(X(bx), X(bx + inward * keyD)), Y(-keyW / 2), keyD, keyW, 'none', white, 0.12);
    s.line(X(bx + inward * keyD), Y(0), X(bx + inward * keyD), Y(-keyW / 2), white, 0.12);
    s.line(X(bx + inward * keyD), Y(0), X(bx + inward * keyD), Y(keyW / 2), white, 0.12);
    s.circle(X(bx + inward * keyD), Y(0), 1.8, 'none', white, 0.12);

    const cx = X(bx + inward * 1.575);
    const relx = -dir * 0.675;
    const syv = sy;
    for (const sgn of [-1, 1]) {
      s.line(X(bx), Y(sgn * syv), X(bx + inward * 1.575 + relx), Y(sgn * syv), white, 0.12);
    }
    const a = Math.atan2(syv, 0.675);
    const p1 = `${cx + relx} ${Y(-syv)}`;
    const p2 = `${cx + relx} ${Y(syv)}`;
    s.path(`M ${p1} A ${threeR} ${threeR} 0 0 ${dir < 0 ? 1 : 0} ${p2}`, white, 0.12);

    s.circle(X(bx + inward * 1.575), Y(0), 0.23, 'none', white, 0.14);
    s.line(X(bx + inward * 1.2), Y(-1.8), X(bx + inward * 1.2), Y(1.8), white, 0.14);
  }

  s.player(X(-8), Y(-3), 0.7, '#e02020', '5');
  s.player(X(-4), Y(2), 0.7, '#e02020', '7');
  s.player(X(3), Y(-2), 0.7, '#2064e0', '4');
  s.player(X(9), Y(1), 0.7, '#2064e0', '10');
  s.circle(X(-1), Y(1), 0.35, '#ffffff', '#222222', 0.07);
  s.line(X(-4), Y(2), X(-1), Y(1), '#e02020', 0.2, '0.6 0.4');
  s.watermark('LibreTactics \u00b7 basketball');
  return s;
}

// -------------------------------------------------------------------- write

const previews = [
  ['football', football()],
  ['volleyball', volleyball()],
  ['basketball', basketball()]
];

for (const [name, svg] of previews) {
  writeFileSync(join(outDir, `${name}.svg`), svg.toString());
  const png = new Resvg(svg.toString(), { fitTo: { mode: 'width', value: 660 } });
  writeFileSync(join(outDir, `${name}.png`), png.render().asPng());
  console.log('generated', name);
}
