import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { createHash } from 'node:crypto';
import { isSolanaSignature } from '../src/shared/solana.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const git = (args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
const staged = process.argv.includes('--staged');
const history = process.argv.includes('--history');
const walk = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap(entry => {
  const path = `${dir}/${entry.name}`;
  return entry.isDirectory() ? walk(path) : [path];
});
const roots = ['app', 'src', 'docs', 'tests', 'scripts', '.github', '.githooks'];
const productionTemplate = 'deploy/production.env.example';
const singleFiles = ['.gitattributes', '.gitignore', '.env.example', 'README.md', 'LICENSE', 'package.json', 'package-lock.json',
  'tsconfig.json', 'eslint.config.mjs', 'deploy/foxy.service', productionTemplate];
const candidates = () => [...roots.filter(dir => existsSync(join(root, dir))).flatMap(walk), ...singleFiles.filter(file => existsSync(join(root, file)))];
const repository = git(['rev-parse', '--show-toplevel']);
const hasGit = repository.status === 0 && join(repository.stdout.trim()) === join(root, '.');
const listed = hasGit ? git(staged ? ['ls-files', '--cached', '-z'] : ['ls-files', '--cached', '--others', '--exclude-standard', '-z']) : null;
if (listed && listed.status !== 0) throw new Error('Git file enumeration failed');
if (staged && !hasGit) throw new Error('The staged scan requires the project Git repository');
const files = listed ? [...new Set(listed.stdout.split('\0').filter(Boolean))] : candidates();
const envFile = existsSync(join(root, '.env')) ? parseEnv(readFileSync(join(root, '.env'), 'utf8')) : {};
const secrets = ['COINGECKO_API_KEY', 'FOXY_HELIUS_RPC_KEY', 'FOXY_TRUSTED_EDGE_KEY'].flatMap(name => [envFile[name], process.env[name]])
  .filter((value): value is string => Boolean(value && value.length >= 8));
const knownFormats = [new RegExp('\\b' + 'CG' + '-[a-zA-Z0-9_-]{16,}\\b'), /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/, /\bgh[pousr]_[a-zA-Z0-9]{30,}\b/, /\bxox[baprs]-[a-zA-Z0-9-]{16,}\b/];
const problems: string[] = [];
const exposedSignatures = new Set<string>();
const visibleDigests = new Set<string>();
const digestText = (contents: string) => createHash('sha256').update(contents.replaceAll('\r\n', '\n').trim()).digest('hex');
const isText = (name: string) => /\.(?:md|txt|ts|tsx|mjs|js|json|jsonl|css|svg|csv|ya?ml)$/i.test(name);

function scan(file: string, contents: string) {
  if (secrets.some(secret => contents.includes(secret)) || knownFormats.some(pattern => pattern.test(contents))) {
    problems.push(`${file} has a credential match`);
  }
  if (isText(file)) {
    visibleDigests.add(digestText(contents));
    for (const value of contents.match(/\b[1-9A-HJ-NP-Za-km-z]{64,88}\b/g) ?? []) {
      if (isSolanaSignature(value)) exposedSignatures.add(value);
    }
  }
}

for (const file of files) {
  if (!singleFiles.includes(file) && !roots.some(dir => file.startsWith(dir + '/'))) {
    problems.push(`${file} is outside approved source paths`);
    continue;
  }
  if (/(?:^|\/)\.env(?:\.|$)/.test(file) && file !== '.env.example') {
    problems.push(`${file} is an environment file`);
    continue;
  }
  if (!staged && !lstatSync(join(root, file)).isFile()) { problems.push(`${file} is not a regular file`); continue; }
  const indexed = staged ? git(['show', `:${file}`]) : null;
  if (indexed && indexed.status !== 0) { problems.push(`${file} could not be read from the index`); continue; }
  const contents = indexed?.stdout ?? readFileSync(join(root, file), 'utf8');
  scan(file, contents);
  if (file === productionTemplate && Object.entries(parseEnv(contents)).some(([name, value]) =>
    value && !(name === 'FOXY_ACCESS_MODE' && value === 'public-single'))) problems.push('Production environment template contains a configured value');
  if (file.startsWith('tests/fixtures/')) {
    if (!contents.includes('_synthetic') || Buffer.byteLength(contents) > 100_000) problems.push(`${file} violates fixture policy`);
  }
}

if (hasGit) {
  for (const path of ['.env', '.env.private', 'evidence/item.json', 'research/notes.md', 'wallet.key', 'credentials.json',
    '.local/m4-private/report.png', '.local/m61-private/local-fixture.key', 'provider-quota.sqlite']) {
    if (git(['check-ignore', '-q', '--', path]).status !== 0) problems.push(`${path} must be Git-ignored`);
  }
  if (git(['check-ignore', '-q', '--', '.env.example']).status !== 1) problems.push('.env.example must remain trackable');
}
let assets = 0;
if (existsSync(join(root, '.next/static'))) {
  for (const asset of walk('.next/static').filter(path => path.endsWith('.js'))) {
    const content = readFileSync(join(root, asset), 'utf8');
    scan(asset, content);
    if (/x-cg-pro-api-key|COINGECKO_API_KEY|FOXY_HELIUS_RPC_KEY|FOXY_TRUSTED_EDGE_KEY|pro-api\.coingecko\.com\/api\/v3/.test(content)) problems.push(`${asset} contains server transport or admission code`);
    assets++;
  }
}

const privateFiles = ['evidence', 'research'].filter(dir => existsSync(join(root, dir))).flatMap(walk).filter(isText);
const historicalObjects = new Set<string>();
let historicalFormat = 'sha1';
if (history) {
  if (!hasGit) throw new Error('The history scan requires the project Git repository');
  const listing = git(['rev-list', '--objects', '--all']);
  const format = git(['rev-parse', '--show-object-format']);
  const patches = git(['log', '--all', '--root', '-m', '-p', '--format=', '--no-ext-diff', '--no-textconv', '--',
    '*.md', '*.txt', '*.js', '*.mjs', '*.ts', '*.tsx', '*.json', '*.jsonl', '*.css', '*.svg', '*.csv', '*.yaml', '*.yml', '.env*',
    'deploy/*.service', productionTemplate]);
  if ([listing, format, patches].some(result => result.status !== 0)) throw new Error('Git history scan could not read all requested objects');
  historicalFormat = format.stdout.trim();
  for (const record of listing.stdout.split(/\r?\n/)) {
    const [object, ...parts] = record.split(' ');
    const name = parts.join(' ');
    if (!object) continue;
    historicalObjects.add(object);
    if (name && name !== '.env.example' && /(?:^|\/)(?:\.env(?:\.|$)|evidence(?:\/|$)|research(?:\/|$)|\.local(?:\/|$)|credentials\.json$)|\.jsonl$/i.test(name)) {
      problems.push('Git history contains a private path or archive');
    }
  }
  // Include all historical additions/removals without logging any matched contents.
  scan('Git history', patches.stdout.replace(/^[-+]/gm, ''));
}
for (const file of privateFiles) {
  const contents = readFileSync(join(root, file), 'utf8');
  const identical = visibleDigests.has(digestText(contents));
  const signatureMatch = exposedSignatures.size > 0 &&
    (contents.match(/\b[1-9A-HJ-NP-Za-km-z]{64,88}\b/g) ?? []).some(signature => exposedSignatures.has(signature));
  const historicalCopy = history && [contents, contents.replaceAll('\r\n', '\n')].some(value => historicalObjects.has(
    createHash(historicalFormat).update(`blob ${Buffer.byteLength(value)}\0`).update(value).digest('hex')));
  if (identical || signatureMatch || historicalCopy) {
    problems.push('A source file or client asset matches private capture material');
    break;
  }
}

for (const problem of problems) console.error(problem);
console.log(`Scanned ${files.length} ${staged ? 'indexed' : 'candidate'} files and ${assets} client JavaScript assets against ${privateFiles.length} private text files. Findings: ${problems.length}.`);
if (history) console.log(`Checked ${historicalObjects.size} reachable Git objects and historical text changes.`);
process.exitCode = problems.length ? 1 : 0;
