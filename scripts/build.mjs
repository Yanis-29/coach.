// Copie dans dist/ les seuls fichiers à publier (ni tests, ni documentation).
import { copyFile, mkdir, rm } from "node:fs/promises";

const files = [
  "index.html", "app.js", "logic.js", "config.js", "manifest.webmanifest",
  "icon-192.png", "icon-512.png", "apple-touch-icon.png"
];

await rm("dist", { recursive: true, force: true });
await mkdir("dist");
await Promise.all(files.map(file => copyFile(file, `dist/${file}`)));
console.log(`${files.length} fichiers copiés dans dist/.`);
