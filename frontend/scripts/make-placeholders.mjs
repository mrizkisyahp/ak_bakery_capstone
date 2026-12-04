// Placeholder untuk preview.
//   node scripts/make-placeholders.mjs                   -> buat gambar + bentuk SVG placeholder (tidak menimpa file yang sudah ada)
//   node scripts/make-placeholders.mjs --reset           -> hapus gambar placeholder yang MASIH asli (yang sudah kamu ganti dilewati)
//   node scripts/make-placeholders.mjs --reset --dry-run -> hanya tampilkan apa yang akan dihapus
//   node scripts/make-placeholders.mjs --reset --force   -> hapus berdasarkan NAMA saja (bisa menghapus aset asli bernama sama!)
//   tambahkan --with-shapes pada --reset agar seal.svg/brush.svg ikut dihapus (jangan, sebelum kamu punya SVG asli)
//   rm -rf .next  buat reset cache Next.js (agar placeholder baru muncul di build)


import sharp from "sharp"; // ikut terpasang bersama Next.js
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = new Set(process.argv.slice(2));
const isReset = args.has("--reset");
const isDryRun = args.has("--dry-run");
const isForce = args.has("--force");
const withShapes = args.has("--with-shapes");

const GROUPS = {
  products: ["choco-banana"],
  best: ["double-choco", "cranberry-cheese"],
  hero: ["poster-1", "poster-2"],
  events: ["hut-jakarta-70"],
  snackbox: ["paket-1", "paket-2", "paket-3", "paket-4"],
  "snack-items": ["roti-manis", "muffin", "bolu-slice", "sosis-solo", "risol-mayo", "pastel", "lemper", "onde-onde"],
  kitchen: ["kitchen-1", "kitchen-2"],
};
const COLORS = ["#c9a27a", "#b5651d", "#8c5a3c", "#d9b38c", "#a0522d", "#e0c097", "#7a4b2a"];

function imageTargets() {
  return Object.entries(GROUPS).flatMap(([folder, names], index) =>
    names.map((name) => ({
      file: path.join("public", "images", folder, `${name}.webp`),
      color: COLORS[index % COLORS.length],
      label: `${folder}/${name}`,
    })),
  );
}

function renderImage({ color, label }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
      <rect width="800" height="600" fill="${color}"/>
      <circle cx="400" cy="300" r="170" fill="rgba(255,255,255,0.25)"/>
      <rect x="0" y="520" width="800" height="80" fill="rgba(0,0,0,0.15)"/>
      <text x="400" y="565" font-size="34" text-anchor="middle" fill="white" font-family="sans-serif">${label}</text>
    </svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 70 }).toBuffer();
}

function shapeTargets() {
  const points = Array.from({ length: 240 }, (_, i) => {
    const angle = (2 * Math.PI * i) / 240;
    const radius = 46 * (0.9 + 0.1 * Math.cos(12 * angle));
    return `${(50 + radius * Math.cos(angle)).toFixed(2)} ${(50 + radius * Math.sin(angle)).toFixed(2)}`;
  });
  return [
    { file: path.join("public", "shapes", "seal.svg"), content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M${points.join(" L")} Z"/></svg>\n` },
    { file: path.join("public", "shapes", "brush.svg"), content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M3 32C14 8 62 2 93 12c8 14 6 44 2 60C78 96 30 98 8 86 0 70 1 48 3 32Z"/></svg>\n` },
  ];
}

const sha = (data) => createHash("sha256").update(data).digest("hex");

function removeEmptyFolders(files) {
  for (const folder of new Set(files.map((file) => path.dirname(file)))) {
    if (existsSync(folder) && readdirSync(folder).length === 0) rmdirSync(folder);
  }
}

// ---------- BUAT ----------
async function create() {
  let created = 0;
  for (const target of imageTargets()) {
    if (existsSync(target.file)) continue;
    mkdirSync(path.dirname(target.file), { recursive: true });
    writeFileSync(target.file, await renderImage(target));
    created += 1;
  }
  for (const { file, content } of shapeTargets()) {
    if (existsSync(file)) continue;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
    created += 1;
  }
  console.log(`Selesai. ${created} file placeholder dibuat (file yang sudah ada tidak ditimpa).`);
}

// ---------- RESET ----------
async function reset() {
  const targets = [
    ...imageTargets().map((target) => ({ ...target, expected: null })),
    ...(withShapes ? shapeTargets().map((target) => ({ ...target, expected: sha(target.content) })) : []),
  ];
  const removed = [];
  const kept = [];

  for (const target of targets) {
    if (!existsSync(target.file)) continue;
    const expected = target.expected ?? sha(await renderImage(target));
    const isStillPlaceholder = sha(readFileSync(target.file)) === expected;

    if (isStillPlaceholder || isForce) {
      removed.push(target.file);
    } else {
      kept.push(target.file);
    }
  }

  for (const file of removed) console.log(`${isDryRun ? "[akan dihapus]" : "dihapus"}  ${file}`);
  for (const file of kept) console.log(`dilewati (sudah bukan placeholder)  ${file}`);

  if (!isDryRun) {
    removed.forEach((file) => rmSync(file));
    removeEmptyFolders(removed);
  }
  console.log(`\n${isDryRun ? "Simulasi: " : ""}${removed.length} placeholder ${isDryRun ? "akan dihapus" : "dihapus"}, ${kept.length} file asli dipertahankan.`);
  if (kept.length > 0 && !isForce) console.log("Jika file di atas ternyata masih placeholder (beda versi sharp), ulangi dengan --force setelah memeriksa daftarnya.");
}

await (isReset ? reset() : create());