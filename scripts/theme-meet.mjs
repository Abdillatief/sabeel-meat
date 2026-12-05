/**
 * One-off codemod: make the meeting screens follow the app light/dark theme.
 * Longest patterns first so partial strings are never rewritten twice.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'src/components/meet';
const files = [
  'src/pages/MeetPage.tsx',
  ...readdirSync(dir)
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => join(dir, name)),
];

const rules = [
  // Solid dark surfaces.
  [/bg-\[#121212\]\/9\d/g, 'bg-[var(--meet-float)]'],
  [/bg-\[#121212\]\/8\d/g, 'bg-[var(--meet-float)]'],
  [/bg-\[#121212\]/g, 'bg-[var(--meet-canvas)]'],
  [/bg-\[#0d1117\]/g, 'bg-[var(--meet-surface-2)]'],
  [/bg-\[#1A1A1A\]/g, 'bg-[var(--meet-surface)]'],
  [/bg-\[#222222\]/g, 'bg-[var(--meet-surface-2)]'],
  [/bg-\[#181818\]/g, 'bg-[var(--meet-surface)]'],
  [/bg-\[#0e0e0e\]/g, 'bg-[var(--meet-surface-2)]'],
  [/bg-black\/40/g, 'bg-[var(--meet-surface-2)]'],
  [/bg-black\/25/g, 'bg-[var(--meet-surface-2)]'],

  // Text: keep a single readable shade per importance level.
  [/text-white\/(?:80|75|70|65|60|55|50)\b/g, 'text-[var(--meet-muted)]'],
  [/text-white\/(?:45|40|35|30|25|20)\b/g, 'text-[var(--meet-faint)]'],
  [/text-white\b(?!\/)/g, 'text-[var(--meet-text)]'],
  [/text-slate-400\b/g, 'text-[var(--meet-muted)]'],
  [/text-slate-300\b/g, 'text-[var(--meet-muted)]'],

  // Borders and hover washes.
  [/border-white\/(?:20|25|30)\b/g, 'border-[var(--meet-line-strong)]'],
  [/border-white\/\d+\b/g, 'border-[var(--meet-line)]'],
  [/hover:bg-white\/\d+\b/g, 'hover:bg-[var(--meet-hover)]'],
  [/hover:bg-white\/\[[^\]]+\]/g, 'hover:bg-[var(--meet-hover)]'],
  [/bg-white\/\[[^\]]+\]/g, 'bg-[var(--meet-hover)]'],
  [/bg-white\/\d+\b/g, 'bg-[var(--meet-hover)]'],
  [/divide-white\/\d+\b/g, 'divide-[var(--meet-line)]'],

  // Baby-blue accent text / outlines need a darker shade on light surfaces.
  [/text-\[#8FD3FF\]/g, 'text-[var(--meet-accent-text)]'],
  [/border-\[#8FD3FF\]\/\d+/g, 'border-[var(--meet-accent-line)]'],
  [/border-\[#8FD3FF\]/g, 'border-[var(--meet-accent-text)]'],
  [/ring-\[#8FD3FF\]\/\d+/g, 'ring-[var(--meet-accent-line)]'],
  [/ring-\[#8FD3FF\]/g, 'ring-[var(--meet-accent-text)]'],
  [/bg-\[#8FD3FF\]\/\d+/g, 'bg-[var(--meet-accent-wash)]'],
  [/bg-\[#8FD3FF\]/g, 'bg-[#8FD3FF]'],

  // Tile gradient becomes a theme-aware utility class.
  [/bg-gradient-to-br from-\[#1b2a36\] via-\[#161616\] to-\[#0e0e0e\]/g, 'sabeel-tile-surface'],
];

let total = 0;
for (const file of files) {
  let source = readFileSync(file, 'utf8');
  const before = source;
  for (const [pattern, replacement] of rules) source = source.replace(pattern, replacement);
  if (source !== before) {
    writeFileSync(file, source);
    const changed = before.split('\n').filter((line, index) => line !== source.split('\n')[index]).length;
    total += changed;
    console.log(`${file}: ${changed} lines`);
  }
}
console.log(`Done — ${total} lines updated.`);
