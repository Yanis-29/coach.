// Une page de partage par nombre de boucles : le titre et l'image s'affichent dans les messageries.
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { createRequire } from "node:module";

const C = createRequire(import.meta.url)("../logic.js");
const SITE = "https://coach.yanis-29.workers.dev";

export async function buildShare() {
  const window = {};
  new Function("window", await readFile("config.js", "utf8"))(window);
  const event = window.COACH_EVENT;
  await mkdir("dist/partage", { recursive: true });
  for (const n of event ? C.LOOP_CHOICES : []) {
    const km = (n * event.loop).toLocaleString("fr-FR");
    const title = `Ma Backyard : ${C.loops(n)}, ${km} km`;
    const text = `Une boucle de ${event.loop} km à chaque heure pile. Départ : ${event.label.toLowerCase()}.`;
    await copyFile(`partage/${n}.jpg`, `dist/partage/${n}.jpg`);
    await writeFile(`dist/partage/${n}.html`, `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${text}">
<meta property="og:url" content="${SITE}/partage/${n}">
<meta property="og:image" content="${SITE}/partage/${n}.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="../icon-192.png">
<style>
body{margin:0;padding:16px;background:#f4f2fd;color:#1c1830;font:1rem/1.5 system-ui,sans-serif;text-align:center}
main{max-width:480px;margin:0 auto}
img{width:100%;height:auto;border-radius:16px}
h1{font-size:1.5rem;margin:16px 0 4px}
p{margin:8px 0}
a{display:block;margin-top:20px;padding:14px;border-radius:12px;background:#5b43c4;color:#fff;font-weight:600;text-decoration:none}
@media (prefers-color-scheme:dark){body{background:#100e1a;color:#f1eefc}a{background:#a996ff;color:#160f33}}
</style>
</head>
<body>
<main>
<img src="${n}.jpg" width="1200" height="630" alt="${title}">
<h1>${title}</h1>
<p>${text}</p>
<p id="days" hidden></p>
<a href="../">Créer ma Backyard</a>
</main>
<script>
const j = Number(new URLSearchParams(location.search).get("j"));
if (j >= 3 && j <= 6) { const p = document.getElementById("days"); p.textContent = j + " séances par semaine"; p.hidden = false; }
</script>
</body>
</html>
`);
  }
}
