// Original, locally drawn vector sprite-sheet generator inspired by GLaDOS (Portal 1), unofficial and unaffiliated with Valve.
// Produces a 1536x2288 SVG atlas (8 cols x 11 rows, 192x208 per cell, 88 frames).
const fs = require("node:fs");
const path = require("node:path");

const W = 192;
const H = 208;

const r2 = (n) => Math.round(n * 100) / 100;
const g = (transform, body, extra = "") =>
  `<g${transform ? ` transform="${transform}"` : ""}${extra ? ` ${extra}` : ""}>${body}</g>`;
const p = (d, fill, extra = "") => `<path d="${d}" fill="${fill}"${extra ? ` ${extra}` : ""}/>`;
const s = (d, stroke, w, extra = "") =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${extra ? ` ${extra}` : ""}/>`;
const c = (cx, cy, r, fill, extra = "") =>
  `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(r)}" fill="${fill}"${extra ? ` ${extra}` : ""}/>`;
const e = (cx, cy, rx, ry, fill, extra = "") =>
  `<ellipse cx="${r2(cx)}" cy="${r2(cy)}" rx="${r2(rx)}" ry="${r2(ry)}" fill="${fill}"${extra ? ` ${extra}` : ""}/>`;
const rect = (x, y, w, h, rx, fill, extra = "") =>
  `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="${r2(rx)}" fill="${fill}"${extra ? ` ${extra}` : ""}/>`;

const DEFS = `<defs>
  <linearGradient id="spineG" x1="0" y1="0" x2="1" y2="0.25">
    <stop offset="0%" stop-color="#14191e"/>
    <stop offset="30%" stop-color="#3a454f"/>
    <stop offset="56%" stop-color="#242c33"/>
    <stop offset="100%" stop-color="#111519"/>
  </linearGradient>
  <linearGradient id="hubG" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#515d68"/>
    <stop offset="48%" stop-color="#272e35"/>
    <stop offset="100%" stop-color="#12161a"/>
  </linearGradient>
  <linearGradient id="shellMain" x1="0.12" y1="0.06" x2="0.92" y2="0.94">
    <stop offset="0%" stop-color="#f8fafb"/>
    <stop offset="40%" stop-color="#e3e9ed"/>
    <stop offset="76%" stop-color="#b9c3cb"/>
    <stop offset="100%" stop-color="#89949e"/>
  </linearGradient>
  <linearGradient id="shellLeft" x1="0.1" y1="0.05" x2="0.9" y2="0.95">
    <stop offset="0%" stop-color="#eff3f6"/>
    <stop offset="50%" stop-color="#cfd7de"/>
    <stop offset="100%" stop-color="#8b96a0"/>
  </linearGradient>
  <linearGradient id="shellCenter" x1="0.2" y1="0.02" x2="0.82" y2="0.98">
    <stop offset="0%" stop-color="#f4f7f9"/>
    <stop offset="45%" stop-color="#d5dde3"/>
    <stop offset="82%" stop-color="#a7b2bb"/>
    <stop offset="100%" stop-color="#7c8791"/>
  </linearGradient>
  <linearGradient id="shellRight" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#dce3e8"/>
    <stop offset="55%" stop-color="#b4bec7"/>
    <stop offset="100%" stop-color="#7e8993"/>
  </linearGradient>
  <linearGradient id="visorG" x1="0.15" y1="0" x2="0.85" y2="1">
    <stop offset="0%" stop-color="#1e242b"/>
    <stop offset="35%" stop-color="#0d1014"/>
    <stop offset="100%" stop-color="#171c22"/>
  </linearGradient>
  <linearGradient id="metalDark" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#454f59"/>
    <stop offset="50%" stop-color="#232930"/>
    <stop offset="100%" stop-color="#12161b"/>
  </linearGradient>
  <linearGradient id="pistonG" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#a0abb5"/>
    <stop offset="45%" stop-color="#55606b"/>
    <stop offset="100%" stop-color="#22272d"/>
  </linearGradient>
  <radialGradient id="eyeYellow" cx="0.38" cy="0.34" r="0.68">
    <stop offset="0%" stop-color="#fffde3"/>
    <stop offset="34%" stop-color="#ffe24d"/>
    <stop offset="76%" stop-color="#f5a614"/>
    <stop offset="100%" stop-color="#bd6b00"/>
  </radialGradient>
  <radialGradient id="eyeRed" cx="0.38" cy="0.34" r="0.68">
    <stop offset="0%" stop-color="#ffe5de"/>
    <stop offset="36%" stop-color="#ff4838"/>
    <stop offset="78%" stop-color="#d91414"/>
    <stop offset="100%" stop-color="#7f0606"/>
  </radialGradient>
  <radialGradient id="eyeWork" cx="0.38" cy="0.34" r="0.68">
    <stop offset="0%" stop-color="#ffffff"/>
    <stop offset="36%" stop-color="#fff17d"/>
    <stop offset="72%" stop-color="#ffb82b"/>
    <stop offset="100%" stop-color="#c96b00"/>
  </radialGradient>
  <linearGradient id="cakeChoc" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0%" stop-color="#5e3420"/>
    <stop offset="42%" stop-color="#452314"/>
    <stop offset="100%" stop-color="#2b140a"/>
  </linearGradient>
  <linearGradient id="cubeFace" x1="0.1" y1="0.05" x2="0.9" y2="0.95">
    <stop offset="0%" stop-color="#f0f4f7"/>
    <stop offset="60%" stop-color="#c5ced6"/>
    <stop offset="100%" stop-color="#99a4af"/>
  </linearGradient>
  <linearGradient id="holoBg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#0d2f40"/>
    <stop offset="100%" stop-color="#081d29"/>
  </linearGradient>
  <linearGradient id="amberHolo" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#3d280b"/>
    <stop offset="100%" stop-color="#1f1405"/>
  </linearGradient>
  <linearGradient id="cableGold" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#f5be4e"/>
    <stop offset="55%" stop-color="#d1881d"/>
    <stop offset="100%" stop-color="#8c550e"/>
  </linearGradient>
</defs>`;

let clipSeq = 0;

function drawApertureMini(cx, cy, r, rotDeg, color) {
  let blades = "";
  for (let i = 0; i < 8; i++) {
    const a = i * 45 + rotDeg;
    blades += g(
      `rotate(${r2(a)} ${r2(cx)} ${r2(cy)})`,
      p(`M${r2(cx + r * 0.28)} ${r2(cy - r * 0.92)} L${r2(cx + r * 0.78)} ${r2(cy - r * 0.45)} L${r2(cx + r * 0.34)} ${r2(cy - r * 0.25)} Z`, color)
    );
  }
  return blades + c(cx, cy, r * 0.96, "none", `stroke="${color}" stroke-width="1.3"`);
}

function drawCake(cx, cy, phase, lift = 0) {
  const fl = Math.sin(phase * Math.PI * 2);
  const fl2 = Math.cos(phase * Math.PI * 4);
  const x = cx;
  const y = cy + lift;

  // Articulated Aperture metallic serving arm + tray anchored cleanly into lower chassis
  const arm =
    s(`M${r2(x + 25)} ${r2(y + 12)} L${r2(x + 44)} ${r2(y + 2)}`, "#1d2329", 7) +
    s(`M${r2(x + 25)} ${r2(y + 12)} L${r2(x + 44)} ${r2(y + 2)}`, "#62707d", 2.8) +
    c(x + 25, y + 12, 3.5, "#333c45", `stroke="#12161a" stroke-width="1.2"`) +
    e(x, y + 14.5, 31, 8.8, "#232930", `stroke="#12161a" stroke-width="1.8"`) +
    e(x, y + 12.2, 28, 7.0, "#d8e0e7", `stroke="#5c6773" stroke-width="1.4"`) +
    e(x, y + 12.2, 22, 4.7, "#f0f4f8");

  // Chocolate cylindrical Black Forest cake body
  const body =
    p(
      `M${r2(x - 22)} ${r2(y - 11)} L${r2(x - 22)} ${r2(y + 8.5)} A22 7.8 0 0 0 ${r2(x + 22)} ${r2(y + 8.5)} L${r2(x + 22)} ${r2(y - 11)} Z`,
      "url(#cakeChoc)",
      `stroke="#1f0e06" stroke-width="2"`
    ) +
    // Cream filling band
    p(
      `M${r2(x - 21)} ${r2(y - 1.5)} A21 6.8 0 0 0 ${r2(x + 21)} ${r2(y - 1.5)} L${r2(x + 21)} ${r2(y + 2.2)} A21 6.8 0 0 1 ${r2(x - 21)} ${r2(y + 2.2)} Z`,
      "#f7e8d6"
    ) +
    // Chocolate flakes
    s(`M${r2(x - 15)} ${r2(y + 5.5)} l3.5 3 M${r2(x - 5)} ${r2(y + 7.5)} l3.5 -2 M${r2(x + 6)} ${r2(y + 6.5)} l4 2 M${r2(x + 15)} ${r2(y + 4.5)} l2.5 3`, "#221008", 1.6);

  // White icing top + scalloped cream dollops
  let puffs = "";
  const puffPos = [
    [-18, -11.5], [-11.5, -7.8], [-4.2, -6.2], [4.2, -6.2], [11.5, -7.8], [18, -11.5],
    [-12.5, -15.5], [0, -16.5], [12.5, -15.5],
  ];
  for (const [px, py] of puffPos) {
    puffs += c(x + px, y + py, 4.3, "#ffffff", `stroke="#bfc8d0" stroke-width="1.1"`);
  }
  const topIcing =
    e(x, y - 11, 22.5, 8.0, "#f8f5ef", `stroke="#2b170e" stroke-width="1.6"`) +
    puffs;

  // Glossy red cherry + striped birthday candle + lively dancing flame
  const candle =
    rect(x - 2.4, y - 29, 4.8, 16, 1.8, "#fff5db", `stroke="#8f6327" stroke-width="1.2"`) +
    s(`M${r2(x - 1.9)} ${r2(y - 24.5)} l3.8 2.6 M${r2(x - 1.9)} ${r2(y - 19)} l3.8 2.6`, "#ff7a29", 1.6) +
    c(x + 9.2, y - 13.2, 4.6, "#e62424", `stroke="#6e0e0e" stroke-width="1.2"`) +
    c(x + 7.7, y - 14.7, 1.5, "#ffaaaa") +
    // Flame
    p(
      `M${r2(x)} ${r2(y - 43 - fl2 * 1.6)} Q${r2(x + 6 + fl * 1.6)} ${r2(y - 34)} ${r2(x)} ${r2(y - 29.5)} Q${r2(x - 6 + fl * 1.6)} ${r2(y - 34)} ${r2(x)} ${r2(y - 43 - fl2 * 1.6)} Z`,
      "#ff9d1c",
      `stroke="#c95b00" stroke-width="0.9"`
    ) +
    p(
      `M${r2(x)} ${r2(y - 39 - fl2)} Q${r2(x + 3 + fl * 0.9)} ${r2(y - 33.5)} ${r2(x)} ${r2(y - 30.5)} Q${r2(x - 3 + fl * 0.9)} ${r2(y - 33.5)} ${r2(x)} ${r2(y - 39 - fl2)} Z`,
      "#fff9b0"
    );

  // Festive Portal blue & orange + gold victory sparkles
  const sp1 = y - 43 + fl * 3.2;
  const sp2 = y - 28 - fl * 3.2;
  const sparkles =
    p(`M${r2(x - 23)} ${r2(sp1 - 5)} l1.6 3.4 3.4 1.6 -3.4 1.6 -1.6 3.4 -1.6 -3.4 -3.4 -1.6 3.4 -1.6 Z`, "#ffd84d") +
    p(`M${r2(x + 25)} ${r2(sp2 - 4.5)} l1.4 3.1 3.1 1.4 -3.1 1.4 -1.4 3.1 -1.4 -3.1 -3.1 -1.4 3.1 -1.4 Z`, "#38d6ff") +
    c(x + 17, y - 40 + fl2 * 2.2, 2.5, "#ff922b") +
    c(x - 16, y - 25 - fl2 * 2.2, 2.0, "#38d6ff");

  return arm + body + topIcing + candle + sparkles;
}

function drawCompanionCube(cx, cy, phase, scanFrac) {
  const bob = Math.sin(phase * Math.PI * 2) * 2.2;
  const x = cx;
  const y = cy + bob;
  const sz = 23;

  // Sleek mechanical cradle arm cleanly BEHIND/UNDER the cube (never obscures the corner!)
  const cradle =
    s(`M${r2(x + 10)} ${r2(y + 24)} L${r2(x + 38)} ${r2(y + 12)}`, "#1d2329", 6.5) +
    s(`M${r2(x + 10)} ${r2(y + 24)} L${r2(x + 38)} ${r2(y + 12)}`, "#5d6a76", 2.4) +
    rect(x - 14, y + sz - 1, 28, 5, 2.5, "#2b333b", `stroke="#12161a" stroke-width="1.5"`) +
    c(x + 12, y + 24, 3.2, "#39434d", `stroke="#12161a" stroke-width="1.2"`);

  // Portal 1 Weighted Companion Cube
  const cube =
    rect(x - sz, y - sz, sz * 2, sz * 2, 6, "#2c333b", `stroke="#14181d" stroke-width="2.2"`) +
    rect(x - sz + 4.5, y - sz + 4.5, (sz - 4.5) * 2, (sz - 4.5) * 2, 3, "#6d7782") +
    // Chamfered corner bumpers
    p(`M${r2(x - sz + 1)} ${r2(y - sz + 11)} L${r2(x - sz + 1)} ${r2(y - sz + 4)} Q${r2(x - sz + 1)} ${r2(y - sz + 1)} ${r2(x - sz + 4)} ${r2(y - sz + 1)} L${r2(x - sz + 11)} ${r2(y - sz + 1)} L${r2(x - sz + 14)} ${r2(y - sz + 6)} L${r2(x - sz + 6)} ${r2(y - sz + 14)} Z`, "url(#cubeFace)", `stroke="#20262c" stroke-width="1.4"`) +
    p(`M${r2(x + sz - 1)} ${r2(y - sz + 11)} L${r2(x + sz - 1)} ${r2(y - sz + 4)} Q${r2(x + sz - 1)} ${r2(y - sz + 1)} ${r2(x + sz - 4)} ${r2(y - sz + 1)} L${r2(x + sz - 11)} ${r2(y - sz + 1)} L${r2(x + sz - 14)} ${r2(y - sz + 6)} L${r2(x + sz - 6)} ${r2(y - sz + 14)} Z`, "url(#cubeFace)", `stroke="#20262c" stroke-width="1.4"`) +
    p(`M${r2(x - sz + 1)} ${r2(y + sz - 11)} L${r2(x - sz + 1)} ${r2(y + sz - 4)} Q${r2(x - sz + 1)} ${r2(y + sz - 1)} ${r2(x - sz + 4)} ${r2(y + sz - 1)} L${r2(x - sz + 11)} ${r2(y + sz - 1)} L${r2(x - sz + 14)} ${r2(y + sz - 6)} L${r2(x - sz + 6)} ${r2(y + sz - 14)} Z`, "url(#cubeFace)", `stroke="#20262c" stroke-width="1.4"`) +
    p(`M${r2(x + sz - 1)} ${r2(y + sz - 11)} L${r2(x + sz - 1)} ${r2(y + sz - 4)} Q${r2(x + sz - 1)} ${r2(y + sz - 1)} ${r2(x + sz - 4)} ${r2(y + sz - 1)} L${r2(x + sz - 11)} ${r2(y + sz - 1)} L${r2(x + sz - 14)} ${r2(y + sz - 6)} L${r2(x + sz - 6)} ${r2(y + sz - 14)} Z`, "url(#cubeFace)", `stroke="#20262c" stroke-width="1.4"`) +
    // Pink accent edge stripes
    s(`M${r2(x)} ${r2(y - sz + 2.5)} v5 M${r2(x)} ${r2(y + sz - 7.5)} v5 M${r2(x - sz + 2.5)} ${r2(y)} h5 M${r2(x + sz - 7.5)} ${r2(y)} h5`, "#f47ab0", 2.4) +
    // Center circular emblem + glowing pink heart
    c(x, y, 12.2, "#dce3e9", `stroke="#242b33" stroke-width="1.8"`) +
    c(x, y, 9.6, "#f0f4f7") +
    p(
      `M${r2(x)} ${r2(y + 6.4)} C${r2(x - 8.5)} ${r2(y + 1.2)} ${r2(x - 8.5)} ${r2(y - 6.8)} ${r2(x - 3.6)} ${r2(y - 6.8)} C${r2(x - 1.3)} ${r2(y - 6.8)} ${r2(x)} ${r2(y - 4.7)} ${r2(x)} ${r2(y - 4.7)} C${r2(x)} ${r2(y - 4.7)} ${r2(x + 1.3)} ${r2(y - 6.8)} ${r2(x + 3.6)} ${r2(y - 6.8)} C${r2(x + 8.5)} ${r2(y - 6.8)} ${r2(x + 8.5)} ${r2(y + 1.2)} ${r2(x)} ${r2(y + 6.4)} Z`,
      "#ff64a6",
      `stroke="#c93676" stroke-width="0.9"`
    ) +
    c(x - 3.1, y - 3.5, 1.3, "#ffc0dc");

  // Crisp cyan laser scan bar sweeping across the cube (high-alpha so GIF keeps every pixel sharp!)
  const scanY = y - sz + 4 + scanFrac * (sz * 2 - 8);
  const scanBar =
    rect(x - sz - 2.5, scanY - 2.2, sz * 2 + 5, 4.4, 2.2, "#30e0ff") +
    s(`M${r2(x - sz - 3)} ${r2(scanY)} H${r2(x + sz + 3)}`, "#ecfeff", 1.7);

  return cradle + cube + scanBar;
}

function drawHoloTerminal(x, y, phase, eyeWorldX, eyeWorldY) {
  const w = 74;
  const h = 54;
  const rot = phase * 360;
  const bar1 = 16 + 22 * (0.5 + 0.5 * Math.sin(phase * Math.PI * 2));
  const bar2 = 12 + 26 * (0.5 + 0.5 * Math.cos(phase * Math.PI * 2 + 1.1));
  const bar3 = 18 + 18 * (0.5 + 0.5 * Math.sin(phase * Math.PI * 4));

  // High-contrast dotted Aperture projection rays from optic to terminal (GIF-safe!)
  const beam =
    s(`M${r2(eyeWorldX)} ${r2(eyeWorldY)} L${r2(x + w - 2)} ${r2(y + 4)}`, "#38d6ff", 2.0, `stroke-dasharray="4 3"`) +
    s(`M${r2(eyeWorldX)} ${r2(eyeWorldY)} L${r2(x + w - 2)} ${r2(y + h - 4)}`, "#38d6ff", 2.0, `stroke-dasharray="4 3"`) +
    s(`M${r2(eyeWorldX)} ${r2(eyeWorldY)} L${r2(x + w - 2)} ${r2(y + h / 2)}`, "#9ef2ff", 1.2, `stroke-dasharray="2 5"`);

  const screen =
    rect(x, y, w, h, 7, "url(#holoBg)", `stroke="#38d6ff" stroke-width="2.3"`) +
    rect(x + 4, y + 4, w - 8, 9, 3, "#123b4f") +
    c(x + 9.5, y + 8.5, 2.4, "#38d6ff") +
    c(x + 16, y + 8.5, 2.4, "#ff922b") +
    s(`M${r2(x + 23)} ${r2(y + 8.5)} H${r2(x + w - 8)}`, "#68d8ff", 1.8) +
    drawApertureMini(x + 17, y + 32, 10.5, rot, "#38d6ff") +
    rect(x + 32, y + 20, 36, 5, 2.5, "#113344") +
    rect(x + 32, y + 20, Math.min(36, bar1), 5, 2.5, "#38d6ff") +
    rect(x + 32, y + 29, 36, 5, 2.5, "#113344") +
    rect(x + 32, y + 29, Math.min(36, bar2), 5, 2.5, "#ff922b") +
    rect(x + 32, y + 38, 36, 5, 2.5, "#113344") +
    rect(x + 32, y + 38, Math.min(36, bar3), 5, 2.5, "#7af0ff") +
    s(`M${r2(x + 8)} ${r2(y + 48)} H${r2(x + w - 8)}`, "#287294", 1.4);

  return beam + screen;
}

function drawWaitingHolo(x, y, phase, col) {
  const bob = Math.sin(phase * Math.PI * 2) * 2.4;
  const py = y + bob;
  const activeDots = col % 4;
  const pulseR = 15.5 + Math.sin(phase * Math.PI * 2) * 1.4;

  // Tiny amber projection tether from the left side pod so it feels projected by GLaDOS!
  const tether =
    s(`M${r2(x + 44)} ${r2(py + 36)} L54 148`, "#ffb52e", 1.8, `stroke-dasharray="3 3"`) +
    c(52, 149, 2.6, "#ffb52e");

  const panel =
    rect(x, py, 48, 52, 10, "url(#amberHolo)", `stroke="#ffb52e" stroke-width="2.3"`) +
    g(
      `rotate(${r2(phase * 180)} ${r2(x + 24)} ${r2(py + 21)})`,
      c(x + 24, py + 21, pulseR, "none", `stroke="#ffaa1d" stroke-width="2" stroke-dasharray="6 4"`)
    ) +
    s(`M${r2(x + 19.5)} ${r2(py + 16)} C${r2(x + 19.5)} ${r2(py + 11.5)} ${r2(x + 28.5)} ${r2(py + 11.5)} ${r2(x + 28.5)} ${r2(py + 16.5)} C${r2(x + 28.5)} ${r2(py + 19.8)} ${r2(x + 24)} ${r2(py + 20.4)} ${r2(x + 24)} ${r2(py + 24)}`, "#ffe375", 3.6) +
    c(x + 24, py + 29.5, 2.2, "#ffe375") +
    c(x + 14, py + 43, 2.6, activeDots >= 1 ? "#ffb52e" : "#5e4114") +
    c(x + 24, py + 43, 2.6, activeDots >= 2 ? "#ffb52e" : "#5e4114") +
    c(x + 34, py + 43, 2.6, activeDots >= 3 ? "#ffb52e" : "#5e4114");

  return tether + panel;
}

function drawNeurotoxinAndSparks(phase, col) {
  const s1 = Math.sin(phase * Math.PI * 2);
  const c1 = Math.cos(phase * Math.PI * 2);
  const rise = (col % 8) * 3.4;

  // Hazard-striped Aperture neurotoxin emitter clearly visible protruding from left pod!
  const emitter = g(
    `rotate(-18 52 142)`,
    rect(24, 132, 30, 16, 4, "#242a30", `stroke="#12161a" stroke-width="2"`) +
    p("M29 133 h6 l-4 14 h-6 Z", "#f5be2e") +
    p("M39 133 h6 l-4 14 h-6 Z", "#f5be2e") +
    rect(18, 134, 8, 12, 2, "#4a5560", `stroke="#12161a" stroke-width="1.6"`) +
    c(21, 140, 2.4, "#5aff4f")
  );

  // Swirling neon-green neurotoxin gas clouds billowing UP and OUT from the nozzle tip!
  const p1y = 114 - ((rise + 0) % 26);
  const p2y = 94 - ((rise + 13) % 28);
  const p3y = 132 - ((rise + 7) % 20);

  const cloudC = g(
    `translate(${r2(c1 * 2)} ${r2(p3y - 124)})`,
    c(20, 128, 10.5, "#36cc30", `stroke="#186315" stroke-width="1.7"`) +
    c(14, 123, 7.2, "#78ff70") +
    c(26, 131, 6.8, "#52eb4b")
  );
  const cloudA = g(
    `translate(${r2(s1 * 2.5)} ${r2(p1y - 104)})`,
    c(22, 100, 12, "#42e03b", `stroke="#196b16" stroke-width="1.8"`) +
    c(33, 95, 9.5, "#65f55d", `stroke="#196b16" stroke-width="1.6"`) +
    c(18, 93, 8, "#94ff87") +
    c(26, 103, 7.5, "#55eb4e")
  );
  const cloudB = g(
    `translate(${r2(-c1 * 3)} ${r2(p2y - 82)})`,
    c(33, 72, 10.5, "#52eb4c", `stroke="#1c7519" stroke-width="1.7"`) +
    c(23, 67, 8, "#91ff85", `stroke="#1c7519" stroke-width="1.5"`) +
    c(39, 66, 6.5, "#adff9e")
  );

  // Sharp electric malfunction sparks popping off rotary joint & faceplate corner
  const sparkA = col % 2 === 0
    ? s("M90 62 L99 52 L96 62 L106 55", "#fff066", 2.8) +
      s("M90 62 L99 52 L96 62 L106 55", "#ffffff", 1.2)
    : s("M114 48 L121 38 L119 47 L128 41", "#54e8ff", 2.7) +
      s("M114 48 L121 38 L119 47 L128 41", "#ffffff", 1.2);

  const sparkB = col % 3 === 0
    ? s("M54 80 L45 73 L50 83 L40 80", "#ff9d2e", 2.5)
    : s("M152 145 L161 152 L156 156 L166 162", "#ffdf4d", 2.5);

  return cloudC + cloudA + cloudB + emitter + sparkA + sparkB;
}

function drawGreetingArmAndWaves(phase, eyeWorldX, eyeWorldY, waveAngle) {
  // Crisp golden Aperture voice-modulation arcs radiating cleanly from optic
  const r1 = 15 + ((phase * 25) % 24);
  const r2v = 15 + (((phase + 0.5) * 25) % 24);
  const waves =
    s(`M${r2(eyeWorldX - r1 * 0.72)} ${r2(eyeWorldY - r1 * 0.55)} A${r2(r1)} ${r2(r1)} 0 0 0 ${r2(eyeWorldX - r1 * 0.72)} ${r2(eyeWorldY + r1 * 0.55)}`, "#ffe054", 2.9) +
    s(`M${r2(eyeWorldX - r2v * 0.72)} ${r2(eyeWorldY - r2v * 0.55)} A${r2(r2v)} ${r2(r2v)} 0 0 0 ${r2(eyeWorldX - r2v * 0.72)} ${r2(eyeWorldY + r2v * 0.55)}`, "#ffae2b", 2.2);

  // Articulated Aperture mini-manipulator anchored directly into left pod (48, 134)
  const arm = g(
    `translate(48 134) rotate(${r2(waveAngle)})`,
    c(0, 0, 5.2, "#232930", `stroke="#12161a" stroke-width="1.6"`) +
    s("M0 0 L-19 -18 L-15 -43", "#1c2228", 8) +
    s("M0 0 L-19 -18 L-15 -43", "#e6ecf0", 4) +
    c(-19, -18, 4.8, "#2b323a", `stroke="#12161a" stroke-width="1.5"`) +
    c(-19, -18, 2.0, "#f0b429") +
    p("M-15 -43 L-25 -53 L-20 -57 L-13 -47 L-6 -57 L-1 -53 L-11 -43 Z", "#f0f4f7", `stroke="#20262c" stroke-width="1.8"`) +
    c(-15, -43, 4.2, "#242b32", `stroke="#12161a" stroke-width="1.4"`) +
    c(-15, -43, 1.8, "#38d6ff")
  );

  return arm + waves;
}

function drawGlados(opts = {}) {
  const {
    bodySwing = 0,
    bodyShiftX = 0,
    bodyShiftY = 0,
    cableSway = 0,
    headTilt = 14,
    headShiftX = 0,
    headShiftY = 0,
    eyeX = 0,
    eyeY = 0,
    eyeMode = "yellow",
    eyeScale = 1,
    blink = 1,
    upperLid = 0,
    lidTilt = 0,
    lowerLid = 0,
    happySmile = false,
    eyeGlow = 0.35,
    ledOn = true,
    prop = "",
    phase = 0,
    col = 0,
    waveAngle = 0,
    cakeLift = 0,
    scanFrac = 0.5,
  } = opts;

  const cs = cableSway;
  const topAnchorX = 78;
  const topAnchorY = 14;

  // 1) Sleek curved Aperture ceiling suspension dome/collar (natural floating silhouette!)
  const ceilingHub =
    p(
      "M50 15 Q78 3 106 15 L103 20 Q78 13 53 20 Z",
      "url(#hubG)",
      `stroke="#111519" stroke-width="2"`
    ) +
    s("M57 14 Q78 8 99 14", "#6e7c89", 1.8) +
    c(59, 15.5, 2.0, "#f0a72b") +
    c(97, 15.5, 2.0, "#f0a72b") +
    rect(69, 15, 18, 6, 2.5, "#1b2127", `stroke="#101418" stroke-width="1.5"`);

  // 2) Upper dark curved spine + looping black & signature ochre-yellow cables
  const backCables =
    s(`M61 18 C${r2(37 + cs * 14)} 38 ${r2(30 + cs * 18)} 68 ${r2(54 + cs * 8)} 96`, "#14181c", 4.6) +
    s(`M61 18 C${r2(37 + cs * 14)} 38 ${r2(30 + cs * 18)} 68 ${r2(54 + cs * 8)} 96`, "#2e363e", 1.3) +
    s(`M92 18 C${r2(111 + cs * 12)} 36 ${r2(113 + cs * 16)} 62 ${r2(101 + cs * 6)} 86`, "#14181c", 4.4) +
    s(`M86 18 C${r2(103 + cs * 10)} 38 ${r2(101 + cs * 14)} 64 ${r2(88 + cs * 5)} 88`, "#181d22", 3.4) +
    s(`M68 18 C${r2(50 + cs * 12)} 42 ${r2(48 + cs * 14)} 72 ${r2(68 + cs * 6)} 94`, "#181d22", 3.5);

  const mainSpine =
    p(
      `M67 17 C${r2(59 + cs * 5)} 44 ${r2(50 + cs * 8)} 68 ${r2(50 + cs * 6)} 84 C${r2(50 + cs * 6)} 96 ${r2(62 + cs * 4)} 104 80 106 L100 98 C${r2(90 + cs * 4)} 88 ${r2(90 + cs * 6)} 52 90 17 Z`,
      "url(#spineG)",
      `stroke="#111519" stroke-width="2.2"`
    ) +
    s(`M74 22 C${r2(67 + cs * 5)} 46 ${r2(61 + cs * 7)} 68 ${r2(63 + cs * 5)} 86`, "#4d5966", 2.5);

  const frontCables =
    // Signature yellow/amber cables matching reference photo
    s(`M86 18 C${r2(90 + cs * 8)} 42 ${r2(82 + cs * 10)} 62 ${r2(80 + cs * 4)} 86`, "#161a1f", 6.2) +
    s(`M86 18 C${r2(90 + cs * 8)} 42 ${r2(82 + cs * 10)} 62 ${r2(80 + cs * 4)} 86`, "url(#cableGold)", 3.8) +
    s(`M86 18 C${r2(90 + cs * 8)} 42 ${r2(82 + cs * 10)} 62 ${r2(80 + cs * 4)} 86`, "#ffdf85", 1.1) +
    s(`M60 20 C${r2(44 + cs * 14)} 48 ${r2(36 + cs * 16)} 78 ${r2(62 + cs * 6)} 98`, "#161a1f", 5.2) +
    s(`M60 20 C${r2(44 + cs * 14)} 48 ${r2(36 + cs * 16)} 78 ${r2(62 + cs * 6)} 98`, "url(#cableGold)", 2.8) +
    // Dark foreground cable loops
    s(`M54 18 C${r2(44 + cs * 14)} 42 ${r2(52 + cs * 12)} 68 ${r2(72 + cs * 5)} 92`, "#14181d", 3.6) +
    s(`M95 18 C${r2(119 + cs * 15)} 34 ${r2(119 + cs * 17)} 58 ${r2(107 + cs * 7)} 84`, "#14181d", 3.4) +
    s(`M42 96 C${r2(30 + cs * 10)} 110 ${r2(32 + cs * 8)} 124 44 134`, "#181d22", 2.2);

  // 3) Bottom-left dark mechanical side pod
  const sidePod = g(
    `rotate(-26 48 150)`,
    rect(30, 134, 30, 34, 4, "url(#metalDark)", `stroke="#111519" stroke-width="2.1"`) +
    s("M35 140 H55 M35 146 H52", "#505b66", 1.8) +
    c(51, 155, 2.2, "#ff8c24") +
    c(51, 155, 0.9, "#ffe19e")
  );

  // 4) Lower curved segmented white ceramic torso (3 overlapping lobes + dark front cavity)
  const torsoLeft =
    p(
      "M54 108 C48 138 54 168 74 184 C81 189 88 189 92 184 L88 114 C74 112 62 110 54 108 Z",
      "url(#shellLeft)",
      `stroke="#232a31" stroke-width="2.3" stroke-linejoin="round"`
    ) +
    s("M59 122 C56 144 61 164 74 177", "#ffffff", 1.5, `opacity="0.55"`);

  const torsoRight =
    p(
      "M114 116 L142 112 C143 144 134 171 114 184 C107 188 100 188 96 183 L110 118 Z",
      "url(#shellRight)",
      `stroke="#232a31" stroke-width="2.3" stroke-linejoin="round"`
    );

  const torsoCenter =
    p(
      "M85 112 C96 110 109 111 120 115 C121 148 115 175 102 189 C94 196 82 194 76 186 C70 166 73 136 85 112 Z",
      "url(#shellCenter)",
      `stroke="#232a31" stroke-width="2.4" stroke-linejoin="round"`
    ) +
    s("M81 124 C78 146 80 166 86 183", "#ffffff", 1.4, `opacity="0.5"`) +
    s("M94 164 C94 174 93 183 90 190", "#6f7b85", 1.2, `opacity="0.6"`) +
    p(
      "M86 136 C92 130 106 131 112 137 C115 144 113 154 105 158 C96 161 86 157 84 148 C83 143 84 139 86 136 Z",
      "#0d1014",
      `stroke="#4c5761" stroke-width="2"`
    ) +
    s("M89 155 C96 158 105 156 110 150", "#8d99a3", 1.4, `opacity="0.7"`);

  // 5) Central dark mechanical rotary joint + hydraulic piston + small left white plate
  const jointX = 104;
  const jointY = 94;
  const headPivotX = 138 + headShiftX;
  const headPivotY = 92 + headShiftY;

  const centralMech =
    rect(68, 68, 56, 46, 6, "url(#metalDark)", `stroke="#12161a" stroke-width="2.2"`) +
    rect(74, 65, 34, 10, 3, "#1b2026", `stroke="#111519" stroke-width="1.6"`) +
    rect(109, 66, 7, 4, 1.5, "#d63030") +
    c(jointX, jointY, 19, "#252c33", `stroke="#111519" stroke-width="2"`) +
    c(jointX, jointY, 14.5, "#191e24", `stroke="#59646f" stroke-width="1.8"`) +
    c(jointX, jointY, 6.5, "#363f48", `stroke="#111519" stroke-width="1.4"`) +
    c(jointX + 7, jointY - 9, 2, "#eb3636") +
    c(86, 103, 2.1, "#7ca6d8") +
    c(86, 110, 2.1, "#6b8fb8") +
    p(
      "M57 87 L74 83 L79 111 L61 114 Z",
      "url(#shellLeft)",
      `stroke="#232a31" stroke-width="2"`
    ) +
    s(`M${jointX} ${jointY} L${r2(headPivotX - 8)} ${r2(headPivotY - 2)}`, "#12161a", 8.5) +
    s(`M${jointX} ${jointY} L${r2(headPivotX - 8)} ${r2(headPivotY - 2)}`, "url(#pistonG)", 5.2) +
    s(`M${jointX} ${jointY} L${r2(headPivotX - 8)} ${r2(headPivotY - 2)}`, "#bac5cf", 1.4) +
    c(jointX, jointY, 4.2, "#4b5560", `stroke="#12161a" stroke-width="1.4"`);

  // 6) THE ICONIC GLaDOS HEAD / FACEPLATE
  const eyeClipId = `ec${++clipSeq}`;
  const eyeFill =
    eyeMode === "red" ? "url(#eyeRed)" : eyeMode === "work" ? "url(#eyeWork)" : "url(#eyeYellow)";
  const haloColor =
    eyeMode === "red" ? "#ff3b30" : eyeMode === "work" ? "#38d6ff" : "#ffe054";

  const ex = eyeX;
  const ey = -4 + eyeY;
  const er = 9.5 * eyeScale;

  const blinkClose = Math.max(0, 1 - blink);
  const topDrop = Math.min(1.05, Math.max(upperLid, blinkClose * 0.62));
  const botLift = Math.min(0.95, Math.max(lowerLid, blinkClose * 0.56));
  const topY = ey - er - 1 + topDrop * (er * 1.95);
  const botY = ey + er + 1 - botLift * (er * 1.95);

  const eyelidShutters =
    `<clipPath id="${eyeClipId}">${c(ex, ey, er + 0.5, "#fff")}</clipPath>` +
    g(
      "",
      (topDrop > 0.01
        ? g(
            `rotate(${r2(lidTilt)} ${r2(ex)} ${r2(ey)})`,
            rect(ex - er - 4, ey - er - 6, (er + 4) * 2, topY - (ey - er - 6), 0, "#14181d") +
            s(`M${r2(ex - er - 3)} ${r2(topY)} H${r2(ex + er + 3)}`, "#5a6673", 1.6)
          )
        : "") +
      (botLift > 0.01
        ? p(
            `M${r2(ex - er - 4)} ${r2(botY + 2.0)} Q${r2(ex)} ${r2(botY - (happySmile ? 6.2 : lowerLid > 0.15 ? 3.5 : 0.8))} ${r2(ex + er + 4)} ${r2(botY + 2.0)} L${r2(ex + er + 4)} ${r2(ey + er + 6)} L${r2(ex - er - 4)} ${r2(ey + er + 6)} Z`,
            "#14181d"
          ) +
          s(`M${r2(ex - er - 3)} ${r2(botY + 1.6)} Q${r2(ex)} ${r2(botY - (happySmile ? 6.2 : lowerLid > 0.15 ? 3.5 : 0.8))} ${r2(ex + er + 3)} ${r2(botY + 1.6)}`, "#5a6673", 1.4)
        : ""),
      `clip-path="url(#${eyeClipId})"`
    );

  const eyeUnit =
    (eyeGlow > 0.25 ? c(ex, ey, er + 2.9, "none", `stroke="${haloColor}" stroke-width="2.2" opacity="${r2(Math.min(0.95, eyeGlow))}"`) : "") +
    e(ex, ey + 0.8, er + 3.2, er + 3.8, "#181d23", `stroke="#4d5863" stroke-width="1.7"`) +
    c(ex, ey, er, eyeFill, `stroke="#20262c" stroke-width="1.3"`) +
    c(ex, ey, er * 0.54, "none", `stroke="${eyeMode === "red" ? "#ffaa9e" : "#ffffff"}" stroke-width="0.95" opacity="0.6"`) +
    e(ex - 3.3, ey - 3.5, 2.8, 1.9, "#ffffff", `opacity="0.92" transform="rotate(-28 ${r2(ex - 3.3)} ${r2(ey - 3.5)})"`) +
    c(ex + 3.2, ey + 3.6, 1.15, "#ffffff", `opacity="0.72"`) +
    eyelidShutters +
    c(ex * 0.55 + 3.5, ey * 0.45 + 15.8, 2.2, ledOn ? "#ff3026" : "#5e1816", `stroke="#111418" stroke-width="0.8"`) +
    (ledOn ? c(ex * 0.55 + 3.0, ey * 0.45 + 15.3, 0.85, "#ffbbb5") : "");

  const faceplate = g(
    `translate(${r2(headPivotX)} ${r2(headPivotY)}) rotate(${r2(headTilt)})`,
    p("M-26 -46 Q-32 0 -24 46 L-18 48 L-18 -48 Z", "#232a31") +
    p("M-23 -47 Q0 -55 24 -47 L26 -41 Q0 -48 -25 -41 Z", "#20262c", `stroke="#111519" stroke-width="1.8"`) +
    s("M-18 -47 Q0 -52 18 -47", "#677480", 1.5) +
    p(
      "M-22 -45 Q0 -51 23 -44 C30 -36 32 10 26 42 C21 51 -16 52 -23 42 C-29 14 -29 -28 -22 -45 Z",
      "url(#shellMain)",
      `stroke="#22282f" stroke-width="2.5" stroke-linejoin="round"`
    ) +
    s("M-19 -39 C-24 -10 -24 18 -19 39", "#ffffff", 1.8, `opacity="0.72"`) +
    s("M-25 -12 h5 M-25 18 h5 M23 -8 h5", "#7f8b96", 1.3) +
    s("M16 -38 C23 -14 23 16 17 38", "#8a96a0", 1.2, `opacity="0.45"`) +
    rect(-16.5, -30, 33, 62, 14, "url(#visorG)", `stroke="#3b444e" stroke-width="2.1"`) +
    s("M-9 -23 H9 M-10 -19 H10 M-10 18 H10 M-9 22 H9 M-7 26 H7", "#2d353e", 1.5) +
    s("M-11 -24 L-4 -27", "#62707d", 1.5, `opacity="0.55"`) +
    eyeUnit
  );

  // World-space optic eye center for laser/voice rays
  const bodyRad = (bodySwing * Math.PI) / 180;
  const headRad = (headTilt * Math.PI) / 180;
  const localEyeX = headPivotX + ex * Math.cos(headRad) - ey * Math.sin(headRad);
  const localEyeY = headPivotY + ex * Math.sin(headRad) + ey * Math.cos(headRad);
  const relX = localEyeX - topAnchorX + bodyShiftX;
  const relY = localEyeY - topAnchorY + bodyShiftY;
  const eyeWorldX = topAnchorX + relX * Math.cos(bodyRad) - relY * Math.sin(bodyRad);
  const eyeWorldY = topAnchorY + relX * Math.sin(bodyRad) + relY * Math.cos(bodyRad);

  const gladosBody = g(
    `translate(${r2(bodyShiftX)} ${r2(bodyShiftY)}) rotate(${r2(bodySwing)} ${topAnchorX} ${topAnchorY})`,
    backCables + sidePod + mainSpine + frontCables + torsoRight + torsoLeft + torsoCenter + centralMech + faceplate
  );

  let propLayer = "";
  if (prop === "hello") {
    propLayer = drawGreetingArmAndWaves(phase, eyeWorldX, eyeWorldY, waveAngle);
  } else if (prop === "cake") {
    propLayer = drawCake(48, 160, phase, cakeLift);
  } else if (prop === "error") {
    propLayer = drawNeurotoxinAndSparks(phase, col);
  } else if (prop === "waiting") {
    propLayer = drawWaitingHolo(11, 112, phase, col);
  } else if (prop === "working") {
    propLayer = drawHoloTerminal(10, 114, phase, eyeWorldX, eyeWorldY);
  } else if (prop === "review") {
    const cubeX = 44;
    const cubeY = 152 + Math.sin(phase * Math.PI * 2) * 2.2;
    const scanY = cubeY - 19 + scanFrac * 38;
    // Crisp GIF-safe cyan laser scanner rays from optic to cube scan bar!
    const scanBeam =
      s(`M${r2(eyeWorldX)} ${r2(eyeWorldY)} L${r2(cubeX - 21)} ${r2(scanY)}`, "#38d6ff", 1.7) +
      s(`M${r2(eyeWorldX)} ${r2(eyeWorldY)} L${r2(cubeX + 21)} ${r2(scanY)}`, "#7cf2ff", 1.9) +
      s(`M${r2(eyeWorldX)} ${r2(eyeWorldY)} L${r2(cubeX)} ${r2(scanY)}`, "#c2fbff", 1.2, `stroke-dasharray="3 3"`);
    propLayer = drawCompanionCube(cubeX, 152, phase, scanFrac) + scanBeam;
  }

  return ceilingHub + gladosBody + propLayer;
}

function pose(r, cIdx) {
  const t = cIdx / 8;
  const a = t * Math.PI * 2;
  const sn = Math.sin(a);
  const cs = Math.cos(a);

  // Row 0: Idle — poised hover, smooth mechanical shutter blink, subtle cable sway, blinking red LED
  if (r === 0) {
    return drawGlados({
      bodySwing: 1.4 * sn,
      bodyShiftY: 1.8 * (1 - cs) * 0.5,
      cableSway: 0.16 * sn,
      headTilt: 14 + 1.8 * cs,
      headShiftY: 1.4 * sn,
      eyeX: [0, 0.5, 0.8, 0.4, 0, -0.5, 0, -0.3][cIdx],
      eyeY: [0, -0.4, -0.4, 0, 0.4, 0.3, 0, -0.2][cIdx],
      blink: [1, 1, 1, 0.45, 0.08, 0.6, 1, 1][cIdx],
      upperLid: 0.14,
      lidTilt: 5,
      eyeGlow: 0.4 + 0.16 * (0.5 + 0.5 * sn),
      ledOn: cIdx < 5,
      phase: t,
      col: cIdx,
    });
  }

  // Row 1: Right — gliding right along ceiling gantry with dynamic trailing pendulum!
  if (r === 1) {
    return drawGlados({
      bodySwing: -7.5 + 2.0 * sn,
      bodyShiftX: -1 + 1.8 * cs,
      bodyShiftY: -1.2 + 1.6 * Math.abs(sn),
      cableSway: -0.62 - 0.14 * sn,
      headTilt: 20 + 2.6 * sn,
      headShiftX: 3.5,
      headShiftY: -1.8 + sn,
      eyeX: 5.8,
      eyeY: -1,
      upperLid: 0.12,
      lidTilt: 6,
      eyeGlow: 0.52,
      ledOn: cIdx % 2 === 0,
      phase: t,
      col: cIdx,
    });
  }

  // Row 2: Left — gliding left along ceiling gantry (carefully framed within safe margins!)
  if (r === 2) {
    return drawGlados({
      bodySwing: 6.2 + 1.8 * sn,
      bodyShiftX: 3 - 1.6 * cs,
      bodyShiftY: -1.2 + 1.6 * Math.abs(sn),
      cableSway: 0.56 + 0.14 * sn,
      headTilt: 3 + 2.5 * sn,
      headShiftX: -4.5,
      headShiftY: -1 + sn,
      eyeX: -6.4,
      eyeY: -1,
      upperLid: 0.12,
      lidTilt: -5,
      eyeGlow: 0.52,
      ledOn: cIdx % 2 === 0,
      phase: t,
      col: cIdx,
    });
  }

  // Row 3: Hello — "Oh. It's you." wake-up dip + golden voice rings + polite Aperture claw wave
  if (r === 3) {
    const dip = [0, 0.45, 0.88, 1.0, 0.92, 0.72, 0.32, 0][cIdx];
    return drawGlados({
      bodySwing: -1.8 * dip,
      bodyShiftY: 3.2 * dip,
      cableSway: 0.18 * sn,
      headTilt: [14, 9, 4, 2, 5, 3, 9, 14][cIdx],
      headShiftX: -3 * dip,
      headShiftY: 3.8 * dip,
      eyeX: [-0.5, -2.5, -3.5, -3, -2, -2.5, -1, -0.5][cIdx],
      eyeY: [0, 0.8, 1.5, 1.2, 0.8, 1.2, 0.5, 0][cIdx],
      eyeScale: 1 + 0.06 * dip,
      blink: [1, 1, 1, 1, 0.55, 1, 1, 1][cIdx],
      upperLid: 0.04,
      lowerLid: [0, 0.08, 0.18, 0.22, 0.20, 0.18, 0.08, 0][cIdx],
      happySmile: true,
      eyeGlow: 0.58 + 0.35 * dip,
      ledOn: true,
      prop: "hello",
      waveAngle: [14, -4, -24, -4, -26, -6, 6, 14][cIdx],
      phase: t,
      col: cIdx,
    });
  }

  // Row 4: Jump / Victory — THE CAKE! Smug triumphant happy optic smile + rising Portal 1 Cake!
  if (r === 4) {
    const pop = [0, 0.5, 0.92, 1.0, 0.96, 1.0, 0.65, 0.18][cIdx];
    return drawGlados({
      bodySwing: -2.2 * pop,
      bodyShiftY: -2.0 * pop,
      cableSway: -0.2 * sn,
      headTilt: [14, 10, 6, 5, 7, 5, 9, 13][cIdx],
      headShiftX: -2 * pop,
      headShiftY: -1.8 * pop,
      eyeX: [-1, -3, -4.2, -4.6, -4.2, -4.6, -3, -1][cIdx],
      eyeY: [0.5, 2.2, 3.8, 4.2, 3.8, 4.2, 2.2, 0.5][cIdx],
      eyeScale: 1 + 0.07 * pop,
      upperLid: 0.02,
      lowerLid: [0.04, 0.14, 0.24, 0.27, 0.25, 0.27, 0.15, 0.06][cIdx],
      happySmile: true,
      eyeGlow: 0.62 + 0.32 * pop,
      ledOn: true,
      prop: "cake",
      cakeLift: (1 - pop) * 15,
      phase: t,
      col: cIdx,
    });
  }

  // Row 5: Error — DEADLY NEUROTOXIN! Furious glowing red optic + angry slanted shutter + sparks + toxic gas!
  if (r === 5) {
    const jx = [0, -2.4, 2.2, -2.6, 2.0, -1.6, 1.2, -0.5][cIdx];
    const jy = [0, 1.4, -1.5, 1.6, -1.3, 1.1, -0.8, 0.4][cIdx];
    return drawGlados({
      bodySwing: jx * 1.2,
      bodyShiftX: jx,
      bodyShiftY: jy,
      cableSway: jx * 0.16,
      headTilt: 16 + jx * 2.0,
      headShiftX: jx * 0.75,
      headShiftY: jy,
      eyeX: [-1, -2, -1, 0, -2, -1, 0, -1][cIdx],
      eyeY: [0, 1, 0, 1, 0, 1, 0, 0][cIdx],
      eyeMode: "red",
      eyeScale: 1.05,
      upperLid: 0.28,
      lidTilt: 24,
      lowerLid: 0.12,
      eyeGlow: 0.88 + 0.07 * Math.abs(sn),
      ledOn: cIdx % 2 === 0,
      prop: "error",
      phase: t,
      col: cIdx,
    });
  }

  // Row 6: Waiting — Signature deadpan passive-aggressive half-lidded stare + amber Aperture '?' holo
  if (r === 6) {
    return drawGlados({
      bodySwing: 1.4 * sn,
      bodyShiftY: 2.0 + 0.8 * cs,
      cableSway: 0.12 * sn,
      headTilt: [10, 9, 8, 8, 9, 10, 11, 10][cIdx],
      headShiftX: -3,
      headShiftY: 3.2,
      eyeX: [-2.5, -2.5, -1, 0.8, 0.8, -1, -2.5, -2.5][cIdx],
      eyeY: [-0.5, -0.5, 0, 0, -0.5, -0.5, -0.5, -0.5][cIdx],
      blink: [1, 1, 1, 1, 1, 1, 0.4, 1][cIdx],
      upperLid: 0.47,
      lidTilt: 8,
      lowerLid: 0.13,
      eyeGlow: 0.45 + 0.12 * cs,
      ledOn: cIdx % 4 < 2,
      prop: "waiting",
      phase: t,
      col: cIdx,
    });
  }

  // Row 7: Working — Active Aperture Science testing holo-terminal projected from optic!
  if (r === 7) {
    return drawGlados({
      bodySwing: -1.2 + 1.1 * sn,
      bodyShiftY: 1.1 * cs,
      cableSway: 0.12 * sn,
      headTilt: 7 + 1.6 * sn,
      headShiftX: -2,
      headShiftY: 2,
      eyeX: [-5.2 + 1.6 * sn, -4.6, -3.5, -4.8, -5.8, -4.4, -3.6, -5.0][cIdx],
      eyeY: [4.5 + 1.4 * cs, 5.2, 6.2, 5.0, 4.2, 5.6, 6.0, 4.8][cIdx],
      eyeMode: "work",
      blink: [1, 1, 1, 1, 1, 0.5, 0.15, 0.75][cIdx],
      upperLid: 0.22,
      lidTilt: 10,
      eyeGlow: 0.82,
      ledOn: cIdx % 2 === 0,
      prop: "working",
      phase: t,
      col: cIdx,
    });
  }

  // Row 8: Review — Laser-scanning the Weighted Companion Cube!
  if (r === 8) {
    const scanFrac = [0.08, 0.26, 0.52, 0.78, 0.92, 0.72, 0.44, 0.20][cIdx];
    return drawGlados({
      bodySwing: -1.4 + 1.0 * sn,
      bodyShiftY: 1.1 * sn,
      cableSway: 0.12 * cs,
      headTilt: 5 + 2.2 * (scanFrac - 0.5),
      headShiftX: -3,
      headShiftY: 2.5,
      eyeX: -5.4,
      eyeY: 2.5 + scanFrac * 6.5,
      blink: [1, 1, 1, 1, 0.55, 0.12, 0.72, 1][cIdx],
      upperLid: 0.16,
      lidTilt: 5,
      eyeGlow: 0.68,
      ledOn: true,
      prop: "review",
      scanFrac,
      phase: t,
      col: cIdx,
    });
  }

  // Rows 9–10: 16 compass gaze directions (0 = North/Up, clockwise every 22.5 deg)
  const dir = (r - 9) * 8 + cIdx;
  const rad = (dir * Math.PI) / 8;
  const ux = Math.sin(rad);
  const uy = -Math.cos(rad);
  return drawGlados({
    bodySwing: -ux * 3.8,
    bodyShiftX: ux * 1.8,
    bodyShiftY: uy * 1.8,
    cableSway: -ux * 0.24,
    headTilt: 14 + ux * 11.5 + uy * 3.5,
    headShiftX: ux * 4.5,
    headShiftY: uy * 4.2,
    eyeX: ux * 7.0,
    eyeY: uy * 10.8,
    upperLid: 0.12,
    lidTilt: 5,
    eyeGlow: 0.52,
    ledOn: true,
    phase: dir / 16,
    col: cIdx,
  });
}

function cell(r, cIdx) {
  return g("translate(7.5 8.5) scale(0.9)", pose(r, cIdx));
}

function buildAtlasSvg() {
  clipSeq = 0;
  const cells = Array.from({ length: 88 }, (_, i) => {
    const r = i >> 3;
    const cIdx = i % 8;
    return g(`translate(${cIdx * W} ${r * H})`, cell(r, cIdx));
  }).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 8}" height="${H * 11}" viewBox="0 0 ${W * 8} ${H * 11}">${DEFS}\n${cells}\n</svg>\n`;
}

if (require.main === module) {
  const outDir = process.argv[2] || path.join(__dirname, "..", "src", "renderer", "pet-assets");
  fs.mkdirSync(outDir, { recursive: true });
  const svg = buildAtlasSvg();
  const outPath = path.join(outDir, "glados-atlas.svg");
  fs.writeFileSync(outPath, svg, "utf8");
  console.log("Wrote", outPath, svg.length, "bytes");
}

module.exports = { buildAtlasSvg, cell };
