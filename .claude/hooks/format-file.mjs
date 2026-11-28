// PostToolUse hook (Write|Edit): format the edited file and report remaining lint errors.
// - web/**/*.{ts,tsx,js,mjs,json,css,html,md}  -> prettier --write (+ eslint --fix for ts/tsx/js)
// - pipeline/**/*.py                            -> ruff format + ruff check --fix
// Never blocks: always exits 0. Remaining lint errors are fed back to Claude as additionalContext.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();

function readPayload() {
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32' });
  return { code: r.status ?? 1, out: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}

function report(text) {
  if (!text) return;
  const lines = text.split(/\r?\n/).slice(0, 15).join('\n');
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: `Lint issues remain:\n${lines}` },
    }),
  );
}

const payload = readPayload();
const file = payload?.tool_input?.file_path || payload?.tool_response?.filePath;
if (!file) process.exit(0);

const abs = path.resolve(file);
const rel = path.relative(root, abs).split(path.sep).join('/');
const ext = path.extname(abs).toLowerCase();

if (rel.startsWith('web/')) {
  const webDir = path.join(root, 'web');
  if (!existsSync(path.join(webDir, 'node_modules'))) process.exit(0);
  const prettierExts = ['.ts', '.tsx', '.js', '.mjs', '.json', '.css', '.html', '.md'];
  if (prettierExts.includes(ext)) run('npx', ['--no-install', 'prettier', '--write', '--log-level', 'warn', abs], webDir);
  if (['.ts', '.tsx', '.js', '.mjs'].includes(ext)) {
    const r = run('npx', ['--no-install', 'eslint', '--fix', abs], webDir);
    if (r.code !== 0) report(r.out);
  }
} else if (rel.startsWith('pipeline/') && ext === '.py') {
  const pipeDir = path.join(root, 'pipeline');
  if (!existsSync(path.join(pipeDir, '.venv'))) process.exit(0);
  run('uv', ['run', '--quiet', 'ruff', 'format', abs], pipeDir);
  const r = run('uv', ['run', '--quiet', 'ruff', 'check', '--fix', '--output-format', 'concise', abs], pipeDir);
  if (r.code !== 0) report(r.out);
}
process.exit(0);
