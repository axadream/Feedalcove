// Claude Code PreToolUse hook: runs `npm run check` before `git commit`. Silent on pass.
// It checks a copy of exactly what the commit will hold, not the files on disk, which may differ.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readCommit } from './commitCommand.mjs';

function block(message) {
  console.error(message);
  process.exit(2);
}

function git(cwd, args, env = {}) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
  return { ok: result.status === 0, out: (result.stdout ?? '').trim(), err: (result.stderr ?? '').trim() };
}

/** Absolute path of the .git folder shared by all worktrees of a repository; empty outside one. */
function commonDir(cwd, globals = []) {
  const { ok, out } = git(cwd, [...globals, 'rev-parse', '--path-format=absolute', '--git-common-dir']);
  return ok ? resolve(out).toLowerCase() : '';
}

const input = JSON.parse(readFileSync(0, 'utf8'));
const commit = readCommit(input.tool_input?.command ?? '');
if (!commit) process.exit(0);

const project = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
let cwd = input.cwd ?? project;
if (commit.block) block(`Commit blocked: ${commit.block}. Run git commit in a command of its own.`);

const adds = [];
for (const step of commit.steps) {
  if (step.cd !== undefined) cwd = resolve(cwd, step.cd);
  else adds.push({ cwd, args: [...step.globals, 'add', ...step.add] });
}
if (!existsSync(cwd)) block(`Commit blocked: the folder ${cwd} was not found, so the commit could not be checked.`);

// Another repository has its own rules. Another worktree of this one is checked like this one.
if (commonDir(cwd, commit.globals) !== commonDir(project)) process.exit(0);
const root = git(cwd, [...commit.globals, 'rev-parse', '--show-toplevel']).out;
const index = git(cwd, [...commit.globals, 'rev-parse', '--path-format=absolute', '--git-path', 'index']).out;

const temp = mkdtempSync(join(tmpdir(), 'pre-commit-'));
const copy = join(temp, 'tree');
const modules = join(copy, 'node_modules');
let failure = '';
try {
  // Staging is played on a copy of the index, so a blocked commit leaves the real one as it was.
  const env = { GIT_INDEX_FILE: join(temp, 'index') };
  if (existsSync(index)) copyFileSync(index, env.GIT_INDEX_FILE);
  if (commit.all) adds.push({ cwd: root, args: ['add', '-u'] });
  for (const add of adds) {
    const { ok, err } = git(add.cwd, add.args, env);
    if (!ok) failure ||= `git add failed: ${err}`;
  }
  const written = git(root, ['checkout-index', '--all', `--prefix=${copy.replaceAll('\\', '/')}/`], env);
  if (!written.ok) failure ||= `the staged files could not be copied: ${written.err}`;

  if (!failure) {
    const installed = [join(root, 'node_modules'), join(project, 'node_modules')].find((dir) => existsSync(dir));
    if (installed) symlinkSync(installed, modules, 'junction');
    const result = spawnSync('npm run check', { shell: true, encoding: 'utf8', cwd: copy });
    if (result.status !== 0) {
      failure = `${result.stdout}\n${result.stderr}`
        .trim()
        .split('\n')
        .filter((line) => !/:\d+:\d+: warning /.test(line))
        .slice(-30)
        .join('\n');
      failure ||= 'npm run check gave no output';
    }
  }
} finally {
  // The link goes first, so that deleting the copy can never reach the real node_modules.
  if (existsSync(modules)) unlinkSync(modules);
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
if (failure) block(`npm run check failed on the staged files, commit blocked:\n${failure}`);
