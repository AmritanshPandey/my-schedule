// Generates every PlanR icon and splash raster from one definition of the mark.
//
//   node scripts/generate-brand-assets.mjs
//
// The mark ("full stop"): two bars burning down to a green dot — the "." in
// "planr.". It is drawn on a 496-unit square: bars 124 tall with 62 gaps, the
// top bar the full 496 wide, the second 320, the dot a 124 circle. The native
// splash (apps/native/src/components/ui/LaunchOverlay.tsx) and the web splash
// (app/layout.tsx) draw the same geometry, so keep all three in step.

import sharp from "sharp";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const IOS_ASSETS = join(ROOT, "apps/native/ios/PlanRNative/Images.xcassets");

const INK = "#0A0A0A";
const GREEN_LIGHT = "#008236";
const GREEN_DARK = "#2FD46E";

/** The mark in a 496 box, placed at (x, y) and scaled by k. */
function glyph({ x, y, k, bar, dot, barOpacity = 1 }) {
  const u = (n) => +(n * k).toFixed(2);
  const o = barOpacity === 1 ? "" : ` fill-opacity="${barOpacity}"`;
  return [
    `<rect x="${x}" y="${y}" width="${u(496)}" height="${u(124)}" rx="${u(62)}" fill="${bar}"${o}/>`,
    `<rect x="${x}" y="${+(y + u(186)).toFixed(2)}" width="${u(320)}" height="${u(124)}" rx="${u(62)}" fill="${bar}"${o}/>`,
    `<circle cx="${+(x + u(62)).toFixed(2)}" cy="${+(y + u(434)).toFixed(2)}" r="${u(62)}" fill="${dot}"/>`,
  ].join("");
}

/**
 * The mark centred in a square canvas, `scale` of the canvas wide, nudged
 * right and down a little: its mass sits top-left, so geometric centring
 * reads as high and left.
 */
function iconSvg({ size = 1024, scale = 0.54, background, radius = 0, bar = "#FFFFFF", dot = GREEN_DARK, barOpacity }) {
  const k = (size * scale) / 496;
  const box = 496 * k;
  const nudge = size * 0.018;
  const x = +((size - box) / 2 + nudge).toFixed(2);
  const y = +((size - box) / 2 + nudge).toFixed(2);
  const bg = background ? `<rect width="${size}" height="${size}" rx="${radius}" fill="${background}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">${bg}${glyph({ x, y, k, bar, dot, barOpacity })}</svg>`;
}

/** Just the mark, edge to edge, for the launch screen. */
function markSvg({ size, bar, dot }) {
  const k = size / 496;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">${glyph({ x: 0, y: 0, k, bar, dot })}</svg>`;
}

async function png(svg, file, { size, flatten } = {}) {
  await mkdir(dirname(file), { recursive: true });
  // Rasterise at 4× for clean edges, then size down: to `size`, or to the
  // SVG's own width (density alone would leave every file 4× too big).
  const own = Number(/width="(\d+(?:\.\d+)?)"/.exec(svg)[1]);
  let img = sharp(Buffer.from(svg), { density: 72 * 4 }).resize(size ?? own, size ?? own);
  if (flatten) img = img.flatten({ background: flatten }).removeAlpha();
  await img.png({ compressionLevel: 9 }).toFile(file);
}

/** A .ico holding PNG frames (valid since Vista; every current browser reads it). */
async function ico(svg, sizes, file) {
  const frames = await Promise.all(sizes.map((s) => sharp(Buffer.from(svg), { density: 72 * 4 }).resize(s, s).png().toBuffer()));
  const header = Buffer.alloc(6 + 16 * frames.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  let offset = header.length;
  frames.forEach((buf, i) => {
    const s = sizes[i];
    const e = 6 + i * 16;
    header.writeUInt8(s >= 256 ? 0 : s, e);
    header.writeUInt8(s >= 256 ? 0 : s, e + 1);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(buf.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += buf.length;
  });
  await writeFile(file, Buffer.concat([header, ...frames]));
}

async function main() {
  // ── iOS app icon: light (any), dark and tinted, single 1024 size ──────────
  const appIcon = join(IOS_ASSETS, "AppIcon.appiconset");
  // Opaque ink tile: App Store icons may not carry alpha.
  await png(iconSvg({ background: INK }), join(appIcon, "AppIcon.png"), { flatten: INK });
  // Dark: transparent, so iOS lays its own dark backdrop behind the mark.
  await png(iconSvg({}), join(appIcon, "AppIcon-Dark.png"));
  // Tinted: grayscale; iOS maps luminance to the tint, so the dot stays the
  // brightest point and the bars sit a step behind it.
  await png(iconSvg({ background: "#000000", bar: "#FFFFFF", barOpacity: 0.72, dot: "#FFFFFF" }), join(appIcon, "AppIcon-Tinted.png"), { flatten: "#000000" });
  await writeFile(
    join(appIcon, "Contents.json"),
    JSON.stringify(
      {
        images: [
          { filename: "AppIcon.png", idiom: "universal", platform: "ios", size: "1024x1024" },
          { appearances: [{ appearance: "luminosity", value: "dark" }], filename: "AppIcon-Dark.png", idiom: "universal", platform: "ios", size: "1024x1024" },
          { appearances: [{ appearance: "luminosity", value: "tinted" }], filename: "AppIcon-Tinted.png", idiom: "universal", platform: "ios", size: "1024x1024" },
        ],
        info: { author: "xcode", version: 1 },
      },
      null,
      2
    ) + "\n"
  );

  // ── iOS launch-screen mark: 72pt, light and dark ───────────────────────────
  const splash = join(IOS_ASSETS, "SplashMark.imageset");
  for (const scale of [1, 2, 3]) {
    const size = 72 * scale;
    await png(markSvg({ size, bar: INK, dot: GREEN_LIGHT }), join(splash, `splash-mark@${scale}x.png`));
    await png(markSvg({ size, bar: "#FFFFFF", dot: GREEN_DARK }), join(splash, `splash-mark-dark@${scale}x.png`));
  }

  // ── PWA ────────────────────────────────────────────────────────────────────
  const pub = join(ROOT, "public");
  const tile = iconSvg({ background: INK, radius: 224 });
  await writeFile(join(pub, "icons/icon.svg"), tile + "\n");
  const square = iconSvg({ background: INK });
  await png(square, join(pub, "icons/icon-192.png"), { size: 192, flatten: INK });
  await png(square, join(pub, "icons/icon-512.png"), { size: 512, flatten: INK });
  // Maskable: full bleed, mark inside the 80% safe circle.
  await png(iconSvg({ background: INK, scale: 0.46 }), join(pub, "icons/maskable-512.png"), { size: 512, flatten: INK });
  // Android's notification badge: a white silhouette on transparent. The OS
  // keeps only the alpha, so a colour tile would show as a grey square.
  await png(iconSvg({ scale: 0.78, bar: "#FFFFFF", dot: "#FFFFFF" }), join(pub, "icons/badge-96.png"), { size: 96 });
  await png(square, join(pub, "apple-touch-icon.png"), { size: 180, flatten: INK });
  // Favicon: bigger mark on a rounded tile so it holds at 16px.
  const fav = iconSvg({ background: INK, radius: 230, scale: 0.62 });
  await writeFile(join(pub, "favicon.svg"), fav + "\n");
  await ico(fav, [16, 32, 48], join(ROOT, "app/favicon.ico"));

  // ── iOS PWA startup images ─────────────────────────────────────────────────
  // What an installed PWA shows before the page paints: the first frame of
  // the HTML splash (#planr-splash) — the 72pt mark centred on the page colour
  // — so the hand-off to it is invisible. One per iPhone screen, per theme;
  // the list is shared with app/layout.tsx, which links them.
  const screens = JSON.parse(await readFile(join(ROOT, "lib/startupScreens.json"), "utf8"));
  for (const { w, h, dpr } of screens) {
    for (const [theme, bg, bar, dot] of [
      ["light", "#FAFAFA", INK, GREEN_LIGHT],
      ["dark", "#0A0A0A", "#FFFFFF", GREEN_DARK],
    ]) {
      const W = w * dpr;
      const H = h * dpr;
      const m = 72 * dpr;
      const mark = await sharp(Buffer.from(markSvg({ size: 72, bar, dot })), { density: 72 * dpr }).resize(m, m).png().toBuffer();
      const file = join(pub, "splash", `startup-${W}x${H}-${theme}.png`);
      await mkdir(dirname(file), { recursive: true });
      await sharp({ create: { width: W, height: H, channels: 3, background: bg } })
        .composite([{ input: mark, left: Math.round((W - m) / 2), top: Math.round((H - m) / 2) }])
        .png({ compressionLevel: 9, palette: true })
        .toFile(file);
    }
  }

  console.log("Brand assets written.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
