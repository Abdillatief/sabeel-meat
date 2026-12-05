import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Generates the installable PWA icons from the single Sabeel source icon so
 * the mobile app always uses exactly the same mark as the website.
 */
const root = path.resolve(import.meta.dirname, '..');
const svg = readFileSync(path.join(root, 'public', 'sabeel-icon.svg'));

async function main() {
  await sharp(svg).resize(192, 192).png().toFile(path.join(root, 'public', 'icon-192.png'));
  await sharp(svg).resize(512, 512).png().toFile(path.join(root, 'public', 'icon-512.png'));

  // Maskable icons need the artwork inside the safe zone: shrink it and centre
  // it on the matte-black background so no crop can clip the mark.
  const inner = await sharp(svg).resize(400, 400).png().toBuffer();
  await sharp({ create: { width: 512, height: 512, channels: 4, background: '#121212' } })
    .composite([{ input: inner, gravity: 'centre' }])
    .png()
    .toFile(path.join(root, 'public', 'icon-maskable-512.png'));

  console.log('Generated icon-192.png, icon-512.png, icon-maskable-512.png');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
