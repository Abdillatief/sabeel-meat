import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

/**
 * Stores the TURN relay credentials as Cloudflare Worker secrets.
 *
 * Create the key once in the Cloudflare dashboard (Realtime → TURN → Create),
 * then run `npm run turn:setup` and paste the Key ID and API token. The values
 * go straight to the Worker — never to Firestore, the repo or the bundle.
 */
const root = fileURLToPath(new URL('..', import.meta.url));

const secrets = [
  { name: 'TURN_KEY_ID', label: 'Cloudflare TURN Key ID', muted: false },
  { name: 'TURN_KEY_API_TOKEN', label: 'Cloudflare TURN API token', muted: true },
];

function ask(question, muted) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (muted) {
      const write = rl._writeToOutput.bind(rl);
      rl._writeToOutput = (text) => {
        if (text.includes(question)) write(text);
        else write('*'.repeat(text.length));
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (muted) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

const values = {};
for (const secret of secrets) {
  // Environment wins, so CI or a one-liner can skip the prompts.
  const fromEnv = String(process.env[secret.name] || '').trim();
  values[secret.name] = fromEnv || (await ask(`${secret.label}: `, secret.muted));
  if (!values[secret.name]) {
    console.error(`✖ ${secret.name} فاضي — مفيش حاجة اتخزنت.`);
    process.exit(1);
  }
}

for (const secret of secrets) {
  console.log(`\n> wrangler secret put ${secret.name}`);
  const result = spawnSync(
    'npx',
    ['wrangler', 'secret', 'put', secret.name],
    {
      cwd: root,
      input: `${values[secret.name]}\n`,
      stdio: ['pipe', 'inherit', 'inherit'],
      shell: process.platform === 'win32',
    }
  );
  if (result.status !== 0) {
    console.error(`✖ فشل تخزين ${secret.name}. راجع إنك مسجّل في wrangler بنفس الحساب.`);
    process.exit(result.status || 1);
  }
}

console.log('\n✅ الأسرار اتخزنت على الـ Worker.');
console.log('افتح /admin واضغط «اختبار الريلاي» للتأكد إن في مسار relay.');
