// One heavy job at a time on this PC: the same queue as pipeline/prague_pipeline/heavy.py
// (`.heavy/` at the repository's root). CI does not queue.
//   node tests/tools/slot.mjs NAME -- COMMAND ...     waits its turn, runs the command
//   import './slot-hold.mjs'                          (from a browser script: held until it ends)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync } from 'node:fs';
import { statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../.heavy/', import.meta.url));
const HELD = 'PRAHA_HEAVY'; // the holder's process id: what it starts does not queue again
const FORGOTTEN_MS = 25 * 60_000;
const GRACE_MS = 10_000;

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const quiet = (f) => {
  try {
    return f();
  } catch {
    return undefined;
  }
};

function alive(pid) {
  try {
    process.kill(pid, 0); // (signal 0 only looks, on Windows too in Node)
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

const read = (path) => quiet(() => readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));

/** mkdir is atomic; a lock of a dead process is renamed aside and dropped. */
function tryLock(dir, who) {
  try {
    mkdirSync(dir);
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const owner = quiet(() => JSON.parse(read(join(dir, 'owner.json'))));
    const empty = () => Date.now() - statSync(dir).mtimeMs > GRACE_MS && readdirSync(dir).length === 0;
    if (owner ? !alive(owner.pid) : quiet(empty)) {
      const aside = `${dir}.dead-${process.pid}`;
      quiet(() => {
        renameSync(dir, aside);
        quiet(() => unlinkSync(join(aside, 'owner.json')));
        rmdirSync(aside);
      });
    }
    return false;
  }
  const since = new Date().toISOString().slice(0, 19).replace('T', ' ');
  writeFileSync(join(dir, 'owner.json'), JSON.stringify({ who, pid: process.pid, since }));
  return true;
}

function dropAlso(dir) {
  quiet(() => unlinkSync(join(dir, 'who')));
  quiet(() => rmdirSync(dir));
}

/** The lock of another tool (a `slot.sh`): a directory with a file `who`, kept young while held. */
function tryAlso(dir, who) {
  try {
    mkdirSync(dir);
  } catch (e) {
    if (e.code !== 'EEXIST') return true; // (its folder is gone: nothing to share with)
    const said = read(join(dir, 'who'));
    const age = quiet(() => Date.now() - statSync(dir).mtimeMs);
    const pid = Number(said?.split(' pid=')[1]);
    if (age !== undefined && (age > FORGOTTEN_MS || (pid && !alive(pid)))) dropAlso(dir);
    return false;
  }
  writeFileSync(join(dir, 'who'), `${who} pid=${process.pid}\n`);
  return true;
}

function first(queue, mine) {
  for (const name of readdirSync(queue).sort()) {
    if (name === mine) return true;
    if (alive(Number(name.split('-')[1]))) return false;
    quiet(() => unlinkSync(join(queue, name)));
  }
  return true;
}

/** Waits its turn and returns what gives it back (also done when the process ends). */
export async function holdSlot(who, root = ROOT) {
  const holder = Number(process.env[HELD]);
  if (process.env.CI || (holder && alive(holder))) return () => {};
  const queue = join(root, 'queue');
  mkdirSync(queue, { recursive: true });
  const mine = `${String(Date.now()).padStart(15, '0')}-${process.pid}`;
  writeFileSync(join(queue, mine), who);
  const lock = join(root, 'lock');
  let also;
  let young;
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    clearInterval(young);
    if (also) dropAlso(also);
    const owner = quiet(() => JSON.parse(read(join(lock, 'owner.json'))));
    if (owner?.pid === process.pid) {
      quiet(() => unlinkSync(join(lock, 'owner.json')));
      quiet(() => rmdirSync(lock));
    }
    quiet(() => unlinkSync(join(queue, mine)));
    delete process.env[HELD];
  };
  process.once('exit', release);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(130));
  let told = false;
  while (!(first(queue, mine) && tryLock(lock, who))) {
    if (!told) console.log(`[heavy] ${who} waits: ${read(join(lock, 'owner.json')) ?? '?'}`);
    told = true;
    await sleep(5000);
  }
  const named = join(root, 'also');
  if (existsSync(named)) {
    const other = read(named).trim();
    while (!tryAlso(other, who)) await sleep(5000);
    also = other;
    young = setInterval(() => quiet(() => utimesSync(other, new Date(), new Date())), 60_000);
    young.unref();
  }
  process.env[HELD] = String(process.pid);
  console.log(`[heavy] ${who} has the PC`);
  return release;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [who, dash, command, ...args] = process.argv.slice(2);
  if (dash !== '--' || !command) {
    console.error('usage: node tests/tools/slot.mjs NAME -- COMMAND ...');
    process.exit(2);
  }
  const release = await holdSlot(who);
  // (npm and npx are .cmd files on Windows: they need the shell)
  const shell = process.platform === 'win32' && /^(npm|npx)$/.test(command);
  const run = spawnSync(command, args, { stdio: 'inherit', shell });
  release();
  process.exit(run.status ?? 1);
}
