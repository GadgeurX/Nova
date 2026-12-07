// Génère les images de marque Nova de l'interface (logo et logotype) depuis nova/icone/nova-icon.svg.
// Usage (depuis apps/ui) : node nova/marque/generate.mjs
import { readFileSync, mkdirSync } from 'node:fs';
import sharp from 'sharp';

const iconSvg = readFileSync('nova/icone/nova-icon.svg', 'utf8');
const inner = iconSvg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const out = 'sources/assets/images/nova';
mkdirSync(out, { recursive: true });

// Tuile arrondie, comme la marque d'origine (coins à 22 %).
const tile = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">
  <defs><clipPath id="r"><rect width="1024" height="1024" rx="225" ry="225"/></clipPath></defs>
  <g clip-path="url(#r)">${inner}</g></svg>`;

// Logotype : tuile + « nova » ; même hauteur que l’original (105), largeur ajustée au mot.
const logotype = (scale, color) => {
  const w = 352 * scale, h = 105 * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 352 105">
  <svg x="0" y="0" width="105" height="105" viewBox="0 0 1024 1024">
    <defs><clipPath id="r"><rect width="1024" height="1024" rx="225" ry="225"/></clipPath></defs>
    <g clip-path="url(#r)">${inner}</g></svg>
  <text x="128" y="80" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="500"
    font-size="96" letter-spacing="-2" fill="${color}">nova</text></svg>`;
};

await sharp(Buffer.from(tile(512))).png().toFile(`${out}/logo.png`);
for (const [suffix, scale] of [['', 1], ['@2x', 2], ['@3x', 3]]) {
  await sharp(Buffer.from(logotype(scale, '#1c1c22'))).png().toFile(`${out}/logotype-dark${suffix}.png`);
  await sharp(Buffer.from(logotype(scale, '#ffffff'))).png().toFile(`${out}/logotype-light${suffix}.png`);
}
// Barre des menus Mac : image modèle (noir sur transparent, teintée par macOS), 36 px = 18 pt @2x.
// Anneau ouvert et étoile à quatre branches de l'icône, sans fond ni lueur.
const trayTemplate = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 1024 1024">
  <circle cx="512" cy="512" r="400" fill="none" stroke="#000" stroke-width="92" stroke-linecap="round"
    stroke-dasharray="500 128.3" transform="rotate(-62 512 512)"/>
  <path d="M512 212 C540 420 604 484 812 512 C604 540 540 604 512 812 C484 604 420 540 212 512 C420 484 484 420 512 212 Z" fill="#000"/>
</svg>`;
mkdirSync('src-tauri/nova/icons/tray', { recursive: true });
await sharp(Buffer.from(trayTemplate)).png().toFile('src-tauri/nova/icons/tray/tray-template.png');
console.log('ok');
// Écoute ambiante active : la même marque avec un point plein en haut à droite (détouré), pour
// que l'écoute se voie toujours dans la barre des menus.
const trayEcoute = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 1024 1024">
  <defs><mask id="m"><rect width="1024" height="1024" fill="#fff"/><circle cx="830" cy="194" r="250" fill="#000"/></mask></defs>
  <g mask="url(#m)">
    <circle cx="512" cy="512" r="400" fill="none" stroke="#000" stroke-width="92" stroke-linecap="round"
      stroke-dasharray="500 128.3" transform="rotate(-62 512 512)"/>
    <path d="M512 212 C540 420 604 484 812 512 C604 540 540 604 512 812 C484 604 420 540 212 512 C420 484 484 420 512 212 Z" fill="#000"/>
  </g>
  <circle cx="830" cy="194" r="170" fill="#000"/>
</svg>`;
await sharp(Buffer.from(trayEcoute)).png().toFile('src-tauri/nova/icons/tray/tray-ecoute-template.png');
