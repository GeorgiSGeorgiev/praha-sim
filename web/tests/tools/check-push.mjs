// What GitHub would find, before a push: lint, unit tests, the build, the first visit (limit 10 MB)
// and the browser test groups without a graphics card, with their times against their limits.
//   npm run check:push                         everything (the browser groups take long)
//   npm run check:push -- --only lint,unit     some steps: lint, unit, pipeline, data, build, visit, e2e
//   npm run check:push -- --groups smoke,view  only these browser groups
// Builds into .heavy/dist and serves it on a port of its own, so no other session's build is touched.
// Logs are in .heavy/check/. It holds the queue for heavy work all along.
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { holdSlot } from './slot.mjs';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const WEB = join(REPO, 'web');
const PIPE = join(REPO, 'pipeline');
const LOGS = join(REPO, '.heavy', 'check');
const DIST = join(REPO, '.heavy', 'dist');
const PORT = 4188;
const SITE_MB = 500; // as deploy.yml
const NEAR = 1 / 3; // of a test's time limit: CI draws in software a few times slower than this PC
const NEAR_GROUP_MIN = 10; // (a CI job should stay under 30 minutes)
const ALL = ['lint', 'unit', 'pipeline', 'data', 'build', 'visit', 'e2e'];

const flag = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1]?.split(',');
};
const only = flag('only') ?? (flag('groups') ? ['build', 'e2e'] : ALL);
const unknown = only.filter((s) => !ALL.includes(s));
if (unknown.length) throw new Error(`unknown step ${unknown}; known: ${ALL}`);

const git = (...args) => spawnSync('git', args, { cwd: REPO, encoding: 'utf8' }).stdout.trim();
const vite = join(WEB, 'node_modules', 'vite', 'bin', 'vite.js');
const playwright = join(WEB, 'node_modules', '@playwright', 'test', 'cli.js');
const rows = []; // [step, ok, seconds, note]

function run(name, command, cwd = WEB, env = {}) {
  const log = join(LOGS, `${name}.log`);
  const out = openSync(log, 'w');
  const t0 = Date.now();
  const r = spawnSync(command, {
    cwd,
    shell: true,
    stdio: ['ignore', out, out],
    env: { ...process.env, ...env },
  });
  closeSync(out);
  const s = (Date.now() - t0) / 1000;
  const ok = r.status === 0;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} (${s.toFixed(0)} s)`);
  if (!ok) {
    const tail = readFileSync(log, 'utf8').trimEnd().split('\n').slice(-15);
    console.log(`${tail.join('\n')}\n     whole log: ${log}`);
  }
  return { ok, s, log };
}

const step = (name, command, cwd) => {
  const r = run(name, command, cwd);
  rows.push([name, r.ok, r.s, '']);
  return r;
};

const dirMB = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .reduce((a, e) => a + statSync(join(e.parentPath, e.name)).size, 0) / 1e6;

const serving = () =>
  fetch(`http://localhost:${PORT}/`).then(
    () => true,
    () => false,
  );

/** The tests of a JSON report that used much of their time limit, the nearest first. */
function slowest(report) {
  const found = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? [])
      for (const t of spec.tests)
        for (const res of t.results)
          if (t.timeout) found.push([res.duration / t.timeout, spec.title, t.timeout]);
    (suite.suites ?? []).forEach(walk);
  };
  (report.suites ?? []).forEach(walk);
  return found.sort((a, b) => b[0] - a[0]);
}

async function browserGroups() {
  const yml = readFileSync(join(REPO, '.github', 'workflows', 'deploy.yml'), 'utf8');
  const inCI = /spec: \[([^\]]+)\]/
    .exec(yml)[1]
    .split(',')
    .map((s) => s.trim());
  const groups = flag('groups') ?? inCI;
  if (await serving()) throw new Error(`port ${PORT} already answers: a server of an earlier run?`);
  // (vite refuses a second preview of a project: another session's server must not stop this one)
  const log = openSync(join(LOGS, 'server.log'), 'w');
  const server = spawn(
    process.execPath,
    [vite, 'preview', '--outDir', DIST, '--port', String(PORT), '--strictPort', '--bypass-lock'],
    { cwd: WEB, stdio: ['ignore', log, log] },
  );
  try {
    for (let i = 0; i < 60 && !(await serving()); i++) await new Promise((ok) => setTimeout(ok, 500));
    if (!(await serving()))
      throw new Error(`no server on port ${PORT}: ${readFileSync(join(LOGS, 'server.log'), 'utf8')}`);
    for (const group of groups) {
      const json = join(LOGS, `e2e-${group}.json`);
      // (no retries: a test that passes only the second time is what CI's log hides)
      const r = run(
        `e2e-${group}`,
        `node "${playwright}" test tests/e2e/${group}.spec.ts --workers=1 --retries=0 --reporter=list,json`,
        WEB,
        { BASE: `http://localhost:${PORT}/`, PLAYWRIGHT_JSON_OUTPUT_NAME: json },
      );
      let note = '';
      try {
        const [top] = slowest(JSON.parse(readFileSync(json, 'utf8')));
        if (top) {
          const [share, title, limit] = top;
          note = `${(share * 100).toFixed(0)} % of ${limit / 1000} s: ${title}`;
          if (share > NEAR) note = `NEAR ITS LIMIT, ${note}`;
        }
      } catch {
        note = 'no report';
      }
      if (r.s > NEAR_GROUP_MIN * 60) note = `LONG GROUP, ${note}`;
      rows.push([`e2e-${group}`, r.ok, r.s, note]);
    }
  } finally {
    server.kill();
  }
}

const release = await holdSlot('check before push');
mkdirSync(LOGS, { recursive: true });
const dirty = git('status', '--porcelain').split('\n').filter(Boolean);
const changed = [...git('diff', '--name-only', 'origin/main').split('\n'), ...dirty];
console.log(`checking the working folder at ${git('log', '-1', '--format=%h %s')}`);
if (dirty.length) console.log(`(with ${dirty.length} uncommitted files, which a push does not take along)`);

if (only.includes('lint')) step('lint-web', 'npm run lint');
if (only.includes('unit')) step('unit-web', 'npm run test');
if (only.includes('pipeline')) {
  step('lint-pipeline', 'uv run ruff check .', PIPE);
  step('unit-pipeline', 'uv run python -m pytest -q -m "not data"', PIPE);
}
if (only.includes('data')) {
  if (changed.some((f) => /(^|\s)(pipeline\/|data\/curated\/)/.test(f))) {
    step('data-tests', 'uv run python -m pytest -q -m data', PIPE);
    const r = run('data-status', 'uv run pp.py status --area pilot', PIPE);
    console.log(`     ${readFileSync(r.log, 'utf8').trimEnd().split('\n').at(-1)}`);
  } else console.log('     data tests left out: nothing under pipeline/ or data/curated/ changed');
}
let built = true;
if (only.includes('build')) {
  built = step('types', 'npx tsc --noEmit').ok;
  built &&= step('build', `node "${vite}" build --outDir "${DIST}" --emptyOutDir`).ok;
  if (built) {
    const mb = dirMB(DIST);
    rows.push(['site size', mb <= SITE_MB, 0, `${mb.toFixed(0)} MB of ${SITE_MB}`]);
  }
}
if (built && only.includes('visit')) {
  const r = run('first-visit', `node tests/e2e/tools/visit.mjs "${DIST}"`);
  const said = readFileSync(r.log, 'utf8').match(/ready after .*|\d+ s later: .*/g) ?? [];
  rows.push(['first-visit', r.ok, r.s, said.join('; ')]);
}
if (built && only.includes('e2e')) await browserGroups();

console.log('\n  result  step                 time    note');
for (const [name, ok, s, note] of rows)
  console.log(
    `  ${ok ? 'ok  ' : 'FAIL'}    ${name.padEnd(18)} ${(s / 60).toFixed(1).padStart(5)} m  ${note}`,
  );
const failed = rows.filter((r) => !r[1]).length;
console.log(failed ? `${failed} step(s) failed: do not push` : 'all passed');
release();
process.exit(failed ? 1 : 0);
