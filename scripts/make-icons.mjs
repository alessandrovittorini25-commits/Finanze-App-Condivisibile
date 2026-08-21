/**
 * Genera le icone PNG dell'app partendo da un disegno SVG.
 * Si esegue una volta sola: `node scripts/make-icons.mjs`
 * (sharp arriva già insieme a Next.js, non serve installare altro).
 */
import sharp from "sharp";
import fs from "node:fs/promises";
import path from "node:path";

const OUT = path.join(process.cwd(), "public");

const logo = (pad) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#4338ca"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="${pad ? 0 : 112}" fill="url(#g)"/>
  <g transform="translate(${pad ? 64 : 0} ${pad ? 64 : 0}) scale(${pad ? 0.75 : 1})">
    <path d="M118 196a34 34 0 0 1 34-34h198a14 14 0 0 1 14 14v22"
          fill="none" stroke="#fff" stroke-width="26" stroke-linecap="round" opacity=".55"/>
    <rect x="118" y="198" width="276" height="160" rx="34" fill="none" stroke="#fff" stroke-width="26"/>
    <circle cx="330" cy="278" r="21" fill="#fff"/>
    <path d="M170 300l38-42 34 30 56-66" fill="none" stroke="#fff" stroke-width="0"/>
  </g>
</svg>`;

await fs.mkdir(OUT, { recursive: true });

await sharp(Buffer.from(logo(false))).resize(192, 192).png().toFile(path.join(OUT, "icon-192.png"));
await sharp(Buffer.from(logo(false))).resize(512, 512).png().toFile(path.join(OUT, "icon-512.png"));
await sharp(Buffer.from(logo(true))).resize(512, 512).png().toFile(path.join(OUT, "icon-maskable.png"));
await sharp(Buffer.from(logo(false))).resize(180, 180).png().toFile(path.join(OUT, "apple-icon.png"));
await fs.writeFile(path.join(OUT, "icon.svg"), logo(false).trim());

console.log("Icone generate in public/");
