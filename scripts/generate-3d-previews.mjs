// Generates perspective 3D previews of the three sport courts into docs/previews/.
// Usage: node scripts/generate-3d-previews.mjs
// The projection reuses the camera math of src/scene3d.ts (cameraGroups: orbit radius,
// elevations and 50-degree FOV) and the same court geometry as the 3D builders.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'docs', 'previews');
mkdirSync(outDir, { recursive: true });

const W = 660;
const H = 495;
const NEAR = 0.5;
const FOV = 50;
const K = W / 2 / Math.tan((FOV * Math.PI) / 360);

class Camera {
  constructor(pos, target) {
    const f = norm(sub(target, pos));
    const r = norm(cross(f, [0, 1, 0]));
    const u = cross(r, f);
    this.p = pos;
    this.f = f;
    this.r = r;
    this.u = u;
  }
  project(p) {
    const v = sub(p, this.p);
    const z = dot(v, this.f);
    const x = dot(v, this.r);
    const y = dot(v, this.u);
    return { x: W / 2 + (x / z) * K, y: H / 2 - (y / z) * K, z, k: K / z };
  }
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};

class Scene {
  constructor() {
    this.items = [];
  }
  add(z, draw) {
    this.items.push({ z, draw });
  }
  render(cam) {
    for (const it of [...this.items].sort((a, b) => b.z - a.z)) it.draw(cam);
  }
}

const depth = (cam, p) => dot(sub(p, cam.p), cam.f);

function seg(out, cam, a, b, color, wM, dash = '', opacity = 1) {
  const pa = cam.project(a);
  const pb = cam.project(b);
  if (pa.z < NEAR || pb.z < NEAR) return;
  const w = Math.max(0.7, (wM * ((pa.k + pb.k) / 2)));
  out.push(
    `<line x1="${pa.x.toFixed(1)}" y1="${pa.y.toFixed(1)}" x2="${pb.x.toFixed(1)}" y2="${pb.y.toFixed(1)}"` +
      ` stroke="${color}" stroke-width="${w.toFixed(1)}" stroke-linecap="round" opacity="${opacity}"` +
      (dash ? ` stroke-dasharray="${dash}"` : '') +
      '/>'
  );
}

function polyline(out, cam, pts, color, wM, close = false) {
  const proj = pts.map((p) => cam.project(p));
  if (proj.some((p) => p.z < NEAR)) return;
  const w = Math.max(0.7, wM * (proj.reduce((s, p) => s + p.k, 0) / proj.length));
  const d = 'M' + proj.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L') + (close ? 'Z' : '');
  out.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${w.toFixed(1)}" stroke-linejoin="round"/>`);
}

function quad(out, cam, pts, fill, opacity = 1, stroke = '', swM = 0.14) {
  const proj = pts.map((p) => cam.project(p));
  if (proj.some((p) => p.z < NEAR)) return;
  const d = 'M' + proj.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L') + 'Z';
  out.push(
    `<path d="${d}" fill="${fill}" opacity="${opacity}"` +
      (stroke ? ` stroke="${stroke}" stroke-width="${Math.max(0.6, swM * proj[0].k).toFixed(1)}"` : '') +
      '/>'
  );
}

function circle3(out, cam, cx, cz, r, color, wM, t0 = 0, t1 = Math.PI * 2, y = 0) {
  const pts = [];
  const n = 64;
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    pts.push([cx + r * Math.cos(t), y, cz + r * Math.sin(t)]);
  }
  polyline(out, cam, pts, color, wM);
}

function spot(out, cam, x, z, color, rM = 0.15) {
  const p = cam.project([x, 0.01, z]);
  if (p.z < NEAR) return;
  out.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${Math.max(1, rM * p.k).toFixed(1)}" fill="${color}"/>`);
}

function shadow(out, cam, x, z, rM) {
  const pts = [];
  for (let i = 0; i <= 14; i++) {
    const t = (i / 14) * Math.PI * 2;
    pts.push([x + rM * Math.cos(t), 0.01, z + rM * Math.sin(t)]);
  }
  quad(out, cam, pts, 'rgba(0,0,0,0.28)', 1);
}

function player(sc, x, z, color) {
  const center = [x, 0.9, z];
  sc.add(depth(sc.cam, center), (cam) => {
    shadow(outBuf, cam, x, z, 0.55);
    seg(outBuf, cam, [x, 0, z], [x, 1.55, z], color, 0.75);
    const h = cam.project([x, 1.95, z]);
    if (h.z > NEAR) {
      outBuf.push(
        `<circle cx="${h.x.toFixed(1)}" cy="${h.y.toFixed(1)}" r="${Math.max(1.5, 0.3 * h.k).toFixed(1)}" fill="#e8c39e" stroke="rgba(0,0,0,0.35)" stroke-width="0.8"/>`
      );
    }
  });
}

function ball(sc, x, y, z, r = 0.35) {
  sc.add(depth(sc.cam, [x, y, z]), (cam) => {
    const p = cam.project([x, y, z]);
    if (p.z < NEAR) return;
    outBuf.push(
      `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${Math.max(1.5, r * p.k).toFixed(1)}" fill="#ffffff" stroke="rgba(0,0,0,0.45)" stroke-width="0.8"/>`
    );
  });
}

let outBuf = [];

function groundQuad(out, cam, x0, z0, x1, z1, fill, y = 0) {
  quad(out, cam, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], fill, 1);
}

function renderSvg(sc, bg) {
  const header =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">` +
    `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/>` +
    `</linearGradient></defs>`;
  const footer = `<text x="14" y="${H - 14}" font-family="system-ui, sans-serif" font-size="15" font-weight="600" fill="rgba(255,255,255,0.75)">LibreTactics \u00b7 3D preview</text></svg>`;
  return header + outBuf.join('') + footer;
}

// ------------------------------------------------------------------ football

function football() {
  outBuf = [];
  const L = 105;
  const Wd = 68;
  const R = L * 0.95;
  const el = 0.6;
  const az = (3 / 12) * Math.PI * 2;
  const cam = new Camera(
    [Math.sin(az) * R * Math.cos(el), R * Math.sin(el), Math.cos(az) * R * Math.cos(el)],
    [0, 0, 0]
  );
  const sc = { cam, add: undefined };
  const scene = new Scene();
  scene.cam = cam;

  const white = '#f5f5f5';
  const line = (a, b) => seg(outBuf, cam, [a[0], 0.02, a[1]], [b[0], 0.02, b[1]], white, 0.16);

  groundQuad(outBuf, cam, -L / 2 - 30, -Wd / 2 - 30, L / 2 + 30, Wd / 2 + 30, '#1c4a2c');
  const bands = 14;
  for (let i = 0; i < bands; i++) {
    const x0 = -L / 2 + (i * L) / bands;
    groundQuad(outBuf, cam, x0, -Wd / 2, x0 + L / bands, Wd / 2, i % 2 === 0 ? '#2e7d3c' : '#287236');
  }

  line([-L / 2, -Wd / 2], [L / 2, -Wd / 2]);
  line([-L / 2, Wd / 2], [L / 2, Wd / 2]);
  line([-L / 2, -Wd / 2], [-L / 2, Wd / 2]);
  line([L / 2, -Wd / 2], [L / 2, Wd / 2]);
  line([0, -Wd / 2], [0, Wd / 2]);
  circle3(outBuf, cam, 0, 0, 9.15, white, 0.16);
  spot(outBuf, cam, 0, 0, white, 0.18);

  for (const ex of [-L / 2, L / 2]) {
    const s = ex > 0 ? -1 : 1;
    line([ex, -20.16], [ex + s * 16.5, -20.16]);
    line([ex, 20.16], [ex + s * 16.5, 20.16]);
    line([ex + s * 16.5, -20.16], [ex + s * 16.5, 20.16]);
    line([ex, -9.16], [ex + s * 5.5, -9.16]);
    line([ex, 9.16], [ex + s * 5.5, 9.16]);
    line([ex + s * 5.5, -9.16], [ex + s * 5.5, 9.16]);
    spot(outBuf, cam, ex + s * 11, 0, white);
    const cx = ex + s * 11;
    const a = Math.acos(5.5 / 9.15);
    const t0 = s > 0 ? -a : Math.PI - a;
    const t1 = s > 0 ? a : Math.PI + a;
    circle3(outBuf, cam, cx, 0, 9.15, white, 0.16, t0, t1);
  }
  const corners = [
    [-L / 2, -Wd / 2, 0, Math.PI / 2],
    [L / 2, -Wd / 2, Math.PI / 2, Math.PI],
    [L / 2, Wd / 2, Math.PI, 1.5 * Math.PI],
    [-L / 2, Wd / 2, 1.5 * Math.PI, 2 * Math.PI]
  ];
  for (const [cx, cz, t0, t1] of corners) circle3(outBuf, cam, cx, cz, 1, white, 0.14, t0, t1);

  scene.add(depth(cam, [L / 2, 1.2, 0]), (c) => drawGoal(c, L / 2, 1));
  scene.add(depth(cam, [-L / 2, 1.2, 0]), (c) => drawGoal(c, -L / 2, -1));

  const home = [
    [-36, -13],
    [-34, 0],
    [-36, 13],
    [-16, -9],
    [-16, 9]
  ];
  const away = [
    [10, -5],
    [14, 5],
    [22, -14],
    [22, 14]
  ];
  player(scene, -50, 0, '#f0a020');
  for (const [x, z] of home) player(scene, x, z, '#e02020');
  for (const [x, z] of away) player(scene, x, z, '#2064e0');
  ball(scene, -9, 0.35, 1);

  scene.render(cam);
  return renderSvg(sc, ['#0b2b1a', '#0d3520']);
}

function drawGoal(cam, ex, dir) {
  const s = ex > 0 ? -1 : 1;
  const post = '#f2f2f2';
  for (const z of [-3.66, 3.66]) {
    seg(outBuf, cam, [ex, 0, z], [ex, 2.44, z], post, 0.18);
    seg(outBuf, cam, [ex, 2.44, z], [ex + s * 2, 0.6, z], post, 0.1);
    seg(outBuf, cam, [ex + s * 2, 0.6, z], [ex + s * 2, 0, z], post, 0.1);
  }
  seg(outBuf, cam, [ex, 2.44, -3.66], [ex, 2.44, 3.66], post, 0.18);
  seg(outBuf, cam, [ex + s * 2, 0.6, -3.66], [ex + s * 2, 0.6, 3.66], post, 0.1);
  quad(
    outBuf,
    cam,
    [
      [ex, 2.44, -3.66],
      [ex + s * 2, 0.6, -3.66],
      [ex + s * 2, 0.6, 3.66],
      [ex, 2.44, 3.66]
    ],
    '#ffffff',
    0.12
  );
}

// ---------------------------------------------------------------- volleyball

function volleyball() {
  outBuf = [];
  const L = 18;
  const Wd = 9;
  const R = L * 0.95;
  const el = 0.6;
  const az = (1 / 12) * Math.PI * 2;
  const cam = new Camera(
    [Math.sin(az) * R * Math.cos(el), R * Math.sin(el), Math.cos(az) * R * Math.cos(el)],
    [0, 0.8, 0]
  );
  const sc = { cam };
  const scene = new Scene();
  scene.cam = cam;

  const white = '#ffffff';
  const line = (a, b) => seg(outBuf, cam, [a[0], 0.02, a[1]], [b[0], 0.02, b[1]], white, 0.1);

  groundQuad(outBuf, cam, -L / 2 - 12, -Wd / 2 - 12, L / 2 + 12, Wd / 2 + 12, '#223a5e');
  groundQuad(outBuf, cam, -L / 2, -Wd / 2, L / 2, Wd / 2, '#2f7fa3');

  line([-L / 2, -Wd / 2], [L / 2, -Wd / 2]);
  line([-L / 2, Wd / 2], [L / 2, Wd / 2]);
  line([-L / 2, -Wd / 2], [-L / 2, Wd / 2]);
  line([L / 2, -Wd / 2], [L / 2, Wd / 2]);
  line([0, -Wd / 2], [0, Wd / 2]);
  line([-3, -Wd / 2], [-3, Wd / 2]);
  line([3, -Wd / 2], [3, Wd / 2]);

  scene.add(depth(cam, [0, 1.7, 0]), (c) => {
    const post = '#28323c';
    for (const z of [-Wd / 2, Wd / 2]) {
      seg(outBuf, c, [0, 0, z], [0, 2.55, z], post, 0.12);
    }
    quad(
      outBuf,
      c,
      [
        [0, 1.0, -Wd / 2],
        [0, 2.3, -Wd / 2],
        [0, 2.3, Wd / 2],
        [0, 1.0, Wd / 2]
      ],
      '#e8e8e8',
      0.35
    );
    seg(outBuf, c, [0, 2.35, -Wd / 2], [0, 2.35, Wd / 2], '#ffffff', 0.14);
  });

  const home = [
    [-1.5, -3],
    [-1.5, 0],
    [-1.5, 3],
    [-7.5, -3],
    [-7.5, 0],
    [-7.5, 3]
  ];
  const away = [
    [1.5, -3],
    [1.5, 0],
    [1.5, 3],
    [7.5, -3],
    [7.5, 0],
    [7.5, 3]
  ];
  for (const [x, z] of home) player(scene, x, z, '#e02020');
  for (const [x, z] of away) player(scene, x, z, '#2064e0');
  ball(scene, 0, 2.75, 0, 0.14);

  scene.render(cam);
  return renderSvg(sc, ['#0b1d33', '#10263f']);
}

// ---------------------------------------------------------------- basketball

function basketball() {
  outBuf = [];
  const L = 28;
  const Wd = 15;
  const R = L * 0.95;
  const el = 0.6;
  const az = (3 / 12) * Math.PI * 2;
  const cam = new Camera(
    [Math.sin(az) * R * Math.cos(el), R * Math.sin(el), Math.cos(az) * R * Math.cos(el)],
    [2, 0.8, 0]
  );
  const sc = { cam };
  const scene = new Scene();
  scene.cam = cam;

  const white = '#ffffff';
  const line = (a, b) => seg(outBuf, cam, [a[0], 0.02, a[1]], [b[0], 0.02, b[1]], white, 0.1);

  groundQuad(outBuf, cam, -L / 2 - 8, -Wd / 2 - 8, L / 2 + 8, Wd / 2 + 8, '#333a40');
  groundQuad(outBuf, cam, -L / 2, -Wd / 2, L / 2, Wd / 2, '#c68642');

  line([-L / 2, -Wd / 2], [L / 2, -Wd / 2]);
  line([-L / 2, Wd / 2], [L / 2, Wd / 2]);
  line([-L / 2, -Wd / 2], [-L / 2, Wd / 2]);
  line([L / 2, -Wd / 2], [L / 2, Wd / 2]);
  line([0, -Wd / 2], [0, Wd / 2]);
  circle3(outBuf, cam, 0, 0, 1.8, white, 0.1);

  const keyW = 4.9;
  const keyD = 5.8;
  const threeR = 6.75;
  for (const dir of [-1, 1]) {
    const bx = (dir * L) / 2;
    const inward = -dir;
    line([bx, -keyW / 2], [bx + inward * keyD, -keyW / 2]);
    line([bx, keyW / 2], [bx + inward * keyD, keyW / 2]);
    line([bx + inward * keyD, -keyW / 2], [bx + inward * keyD, keyW / 2]);
    circle3(outBuf, cam, bx + inward * keyD, 0, 1.8, white, 0.1);
    const cx = bx + inward * 1.575;
    const px = cx - dir * 0.675;
    const sy = Math.sqrt(threeR * threeR - 0.675 * 0.675);
    line([bx, -sy], [px, -sy]);
    line([bx, sy], [px, sy]);
    const a1 = Math.atan2(sy, px - cx);
    const t0 = dir > 0 ? a1 : -a1;
    const t1 = dir > 0 ? 2 * Math.PI - a1 : a1;
    circle3(outBuf, cam, cx, 0, threeR, white, 0.1, t0, t1);
  }

  scene.add(depth(cam, [L / 2, 2, 0]), (c) => drawHoop(c, L / 2));
  scene.add(depth(cam, [-L / 2, 2, 0]), (c) => drawHoop(c, -L / 2));

  const home = [
    [-2, 0],
    [-6, 4.5],
    [-6, -4.5],
    [-11, 2.2],
    [-11, -2.2]
  ];
  const away = [
    [6, 0],
    [10, 4.5],
    [10, -4.5]
  ];
  for (const [x, z] of home) player(scene, x, z, '#e02020');
  for (const [x, z] of away) player(scene, x, z, '#2064e0');
  ball(scene, 3.5, 2.2, 1.5, 0.13);

  scene.render(cam);
  return renderSvg(sc, ['#101418', '#161b21']);
}

function drawHoop(cam, bx) {
  const dir = bx > 0 ? 1 : -1;
  const inward = -dir;
  const post = '#3c4650';
  seg(outBuf, cam, [bx + dir * 1.2, 0, 0], [bx + dir * 1.2, 3.9, 0], post, 0.18);
  seg(outBuf, cam, [bx + dir * 1.2, 3.85, 0], [bx + inward * 1.2, 3.85, 0], post, 0.12);
  quad(
    outBuf,
    cam,
    [
      [bx + inward * 1.2, 2.87, -0.9],
      [bx + inward * 1.2, 3.92, -0.9],
      [bx + inward * 1.2, 3.92, 0.9],
      [bx + inward * 1.2, 2.87, 0.9]
    ],
    '#f4f4f4',
    0.85
  );
  const rimX = bx + inward * 1.575;
  const rimPts = [];
  for (let i = 0; i <= 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    rimPts.push([rimX + 0.23 * Math.cos(t), 3.05, 0.23 * Math.sin(t)]);
  }
  polyline(outBuf, cam, rimPts, '#e0642a', 0.06, true);
  for (const z of [-0.16, 0, 0.16]) {
    seg(outBuf, cam, [rimX + 0.2, 3.03, z * 1.2], [rimX + 0.12, 2.65, z], '#ffffff', 0.03, '', 0.7);
  }
}

// ------------------------------------------------------------------- output

const previews = [
  ['3d-football', football()],
  ['3d-volleyball', volleyball()],
  ['3d-basketball', basketball()]
];

for (const [name, svg] of previews) {
  writeFileSync(join(outDir, `${name}.svg`), svg);
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: 660 } });
  writeFileSync(join(outDir, `${name}.png`), png.render().asPng());
  console.log(`docs/previews/${name}.svg + .png`);
}
