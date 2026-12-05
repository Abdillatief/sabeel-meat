import sharp from 'sharp';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

/**
 * Makes the Android launcher and splash artwork from the exact same Sabeel
 * icon used by the website and PWA. No third-party marks or default assets.
 */
const root = path.resolve(import.meta.dirname, '..');
const res = path.join(root, 'android', 'app', 'src', 'main', 'res');
const svg = readFileSync(path.join(root, 'public', 'sabeel-icon.svg'));
const maskable = path.join(root, 'public', 'icon-maskable-512.png');

const launcherDensities = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const foregroundDensities = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };

async function main() {
  for (const [density, size] of Object.entries(launcherDensities)) {
    const folder = path.join(res, `mipmap-${density}`);
    const png = await sharp(maskable).resize(size, size).png().toBuffer();
    await sharp(png).toFile(path.join(folder, 'ic_launcher.png'));
    await sharp(png).toFile(path.join(folder, 'ic_launcher_round.png'));
  }

  for (const [density, size] of Object.entries(foregroundDensities)) {
    const markSize = Math.round(size * 0.68);
    const mark = await sharp(svg).resize(markSize, markSize).png().toBuffer();
    await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: mark, gravity: 'centre' }])
      .png()
      .toFile(path.join(res, `mipmap-${density}`, 'ic_launcher_foreground.png'));
  }

  const splashFolders = readdirSync(res).filter((name) => name.startsWith('drawable'));
  for (const folder of splashFolders) {
    const splashPath = path.join(res, folder, 'splash.png');
    let meta;
    try {
      meta = await sharp(splashPath).metadata();
    } catch {
      continue;
    }
    if (!meta.width || !meta.height) continue;
    const markSize = Math.round(Math.min(meta.width, meta.height) * 0.34);
    const mark = await sharp(svg).resize(markSize, markSize).png().toBuffer();
    await sharp({ create: { width: meta.width, height: meta.height, channels: 4, background: '#121212' } })
      .composite([{ input: mark, gravity: 'centre' }])
      .png()
      .toFile(splashPath);
  }

  console.log('Android launcher icons and splash screens now match sabeel-icon.svg');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
