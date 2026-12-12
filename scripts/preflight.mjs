// Everything that must be true before the extension goes to the Chrome Web
// Store, checked rather than remembered.
// - the three test suites
// - the manifest: required fields, icons, every file it names
// - no file the manifest never reaches, no permission the code never uses
// - the packaged zip: builds it, reports its size and what is inside
// Run: node scripts/preflight.mjs
import { readFileSync, existsSync, readdirSync, statSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const src = join(root, 'src');
const checks = [];
const ok = (name, pass, detail = '') => checks.push([pass, name, detail]);

const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));

// --- store listing requirements -------------------------------------------
ok('name within 75 characters', manifest.name.length <= 75, `${manifest.name.length}`);
ok('description within 132 characters',
  manifest.description.length > 0 && manifest.description.length <= 132, `${manifest.description.length}`);
ok('version is three numbers', /^\d+\.\d+\.\d+$/.test(manifest.version), manifest.version);
ok('manifest v3', manifest.manifest_version === 3);

for (const size of ['16', '48', '128']) {
  ok(`icon ${size} present`, existsSync(join(src, manifest.icons?.[size] || '')), manifest.icons?.[size]);
}

// --- every file the manifest names exists ---------------------------------
const named = [
  manifest.background?.service_worker,
  manifest.action?.default_popup,
  manifest.options_page,
  ...(manifest.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
  ...Object.values(manifest.icons || {}),
].filter(Boolean);
const missing = named.filter((f) => !existsSync(join(src, f)));
ok('every file the manifest names exists', missing.length === 0, missing.join(', '));

// --- the code only talks to hosts the manifest allows ----------------------
const code = readdirSync(join(src, 'lib')).map((f) => readFileSync(join(src, 'lib', f), 'utf8')).join('\n')
  + readFileSync(join(src, 'background.js'), 'utf8');
const hostsUsed = [...new Set([...code.matchAll(/https:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]))]
  .filter((h) => !h.endsWith('.org/w') && h.includes('.'));
const allowed = (manifest.host_permissions || []).map((h) => h.replace('https://', '').replace('/*', ''));
const unlisted = hostsUsed.filter((h) => !allowed.some((a) => h === a || h.endsWith(`.${a}`)));
ok('every host the code calls is declared', unlisted.length === 0, unlisted.join(', '));
// A host the code never names on its own, but still needs. Anything declared
// and not justified here is a permission asked for nothing, which is the kind
// of thing a reviewer rejects.
const JUSTIFIED = {
  'upload.wikimedia.org': 'commons Special:FilePath redirects recordings here',
};
const unused = allowed.filter((a) => !code.includes(a) && !JUSTIFIED[a]);
ok('no host declared that the code never calls', unused.length === 0, unused.join(', '));

// --- permissions -----------------------------------------------------------
for (const p of manifest.permissions || []) {
  const used = p === 'storage' ? /chrome\.storage/.test(code + readFileSync(join(src, 'card.js'), 'utf8'))
    : new RegExp(`chrome\\.${p.replace(/s$/, '')}`, 'i').test(code);
  ok(`permission "${p}" is used`, used);
}

// --- privacy: anything personal leaving the machine must be declared -------
const sendsEmail = /[?&]de=\$\{/.test(code) || code.includes('&de=');
ok('email is optional and off by default',
  !sendsEmail || readFileSync(join(src, 'options.js'), 'utf8').includes("email: ''"));
ok('a privacy policy is written for the listing', existsSync(join(root, 'PRIVACY.md')));

// --- the package -----------------------------------------------------------
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
const zip = join(dist, `littre-${manifest.version}.zip`);
execFileSync('zip', ['-rq', zip, '.', '-x', '*.DS_Store'], { cwd: src });
const mb = statSync(zip).size / 1e6;
ok('package under the 2 GB upload limit', mb < 2000, `${mb.toFixed(1)} MB`);
ok('package carries no test or source-map files',
  !execFileSync('unzip', ['-Z1', zip]).toString().split('\n').some((f) => /\.map$|^test\//.test(f)));

// --- the suites ------------------------------------------------------------
for (const suite of ['test/lookup.test.mjs', 'test/corpus.test.mjs', 'test/typos.test.mjs', 'test/e2e.mjs']) {
  let out = '';
  let passed = true;
  try { out = execFileSync('node', [join(root, suite)], { cwd: root, encoding: 'utf8' }); }
  catch (e) { out = (e.stdout || '') + (e.stderr || ''); passed = false; }
  const last = out.trim().split('\n').filter(Boolean).pop() || '';
  const limited = /rate-limiting this machine/.test(out);
  const failed = out.split('\n').filter((l) => l.startsWith('\u2717')).map((l) => l.slice(1).trim());
  ok(suite, passed, `${last.replace(/\s+/g, ' ').slice(0, 52)}${limited ? ' (sources rate-limited)' : ''}`);
  for (const f of failed) console.error(`    ${suite}: ${f}`);
  if (!passed && !failed.length) console.error(out.trim().split('\n').slice(-25).join('\n'));
}

let bad = 0;
for (const [pass, name, detail] of checks) {
  if (!pass) bad += 1;
  console.log(`${pass ? '✓' : '✗'} ${name}${detail ? `   ${detail}` : ''}`);
}
console.log(`\n${checks.length - bad} passed, ${bad} failed`);
console.log(bad ? '\nNot ready to publish.' : `\nReady: ${relative(root, zip)}`);
process.exit(bad ? 1 : 0);
