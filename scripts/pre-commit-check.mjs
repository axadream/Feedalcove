// Claude Code PreToolUse hook: runs `npm run check` before `git commit`. Silent on pass.
// It checks a copy of exactly what the commit will hold, not the files on disk, which may differ.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { readCommit } from './commitCommand.mjs';

function block(message) {
  console.error(message);
  process.exit(2);
}

function git(cwd, args, env = {}) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
  return { ok: result.status === 0, out: (result.stdout ?? '').trim(), err: (result.stderr ?? '').trim() };
}

/** `[shared .git folder, top folder, index file]` of the checkout at `cwd`; empty outside a repository. */
function checkout(cwd, globals = []) {
  const asked = ['--path-format=absolute', '--git-common-dir', '--show-toplevel', '--git-path', 'index'];
  const { ok, out } = git(cwd, [...globals, 'rev-parse', ...asked]);
  return ok ? out.split(/\r?\n/).map((path) => resolve(path)) : [];
}

/** Runs the check on a copy of what the commit will hold, made in `temp`. Returns what went wrong, or ''. */
function checkStaged({ root, index, adds, temp, modules }) {
  // Staging is played on a copy of the index, so a blocked commit leaves the real one as it was.
  const env = { GIT_INDEX_FILE: join(temp, 'index') };
  if (existsSync(index)) copyFileSync(index, env.GIT_INDEX_FILE);
  for (const add of adds) {
    const { ok, err } = git(add.cwd, add.args, env);
    if (!ok) return `git add failed: ${err}`;
  }
  const copy = dirname(modules);
  const written = git(root, ['checkout-index', '--all', `--prefix=${copy.replaceAll('\\', '/')}/`], env);
  if (!written.ok) return `the staged files could not be copied: ${written.err}`;

  const installed = [join(root, 'node_modules'), join(project, 'node_modules')].find((dir) => existsSync(dir));
  if (installed) symlinkSync(installed, modules, 'junction');
  const result = spawnSync('npm run check', { shell: true, encoding: 'utf8', cwd: copy });
  if (result.status === 0) return '';
  const output = `${result.stdout}\n${result.stderr}`
    .trim()
    .split('\n')
    .filter((line) => !/:\d+:\d+: warning /.test(line))
    .slice(-30)
    .join('\n');
  return output || 'npm run check gave no output';
}

const input = JSON.parse(readFileSync(0, 'utf8'));
const commit = readCommit(input.tool_input?.command ?? '');
if (!commit) process.exit(0);
if (commit.block) block(`Commit blocked: ${commit.block}. Run git commit in a command of its own.`);

const project = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
let cwd = input.cwd ?? project;
const adds = [];
for (const step of commit.steps) {
  if (step.cd !== undefined) cwd = resolve(cwd, step.cd);
  else adds.push({ cwd, args: [...step.globals, 'add', ...step.add] });
}
if (!existsSync(cwd)) block(`Commit blocked: the folder ${cwd} was not found, so the commit could not be checked.`);

// Another repository has its own rules. Another worktree of this one is checked like this one.
const [shared, root, index] = checkout(cwd, commit.globals);
if (shared?.toLowerCase() !== checkout(project)[0]?.toLowerCase()) process.exit(0);
if (commit.all) adds.push({ cwd: root, args: ['add', '-u'] });

const temp = mkdtempSync(join(tmpdir(), 'pre-commit-'));
const modules = join(temp, 'tree', 'node_modules');
let failure;
try {
  failure = checkStaged({ root, index, adds, temp, modules });
} finally {
  // The link goes first, so that deleting the copy can never reach the real node_modules.
  if (existsSync(modules)) unlinkSync(modules);
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
if (failure) block(`npm run check failed on the staged files, commit blocked:\n${failure}`);
