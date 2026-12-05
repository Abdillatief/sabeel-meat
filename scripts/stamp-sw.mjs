import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Runs after `vite build`. Gives the service worker a brand-new version on
 * every deployment so an installed app detects the update and asks the user.
 */
const root = path.resolve(import.meta.dirname, '..');
const version = process.env.SABEEL_BUILD_STAMP || Date.now().toString(36);
const template = readFileSync(path.join(root, 'sw.template.js'), 'utf8');
writeFileSync(path.join(root, 'dist', 'sw.js'), template.replaceAll('__SABEEL_VERSION__', version));
console.log(`Stamped service worker version ${version}`);
