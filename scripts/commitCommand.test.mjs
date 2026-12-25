// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readCommit } from './commitCommand.mjs';

describe('readCommit', () => {
  it.each([
    'git status',
    'git log --grep commit',
    'git show commit',
    'git diff; echo "git commit"',
    "git log --format='%h commit'",
    'npm run check # then git commit',
    'gh pr create --title "x" --body "run git commit"',
  ])('sees no commit in: %s', (line) => {
    expect(readCommit(line)).toBeNull();
  });

  it.each([
    'git commit -m "a; b"',
    'git.exe --no-pager commit -m x',
    '& "C:\\Program Files\\Git\\cmd\\git.exe" commit -m x',
    'git commit --amend --no-edit',
    'git commit -q -m x 2>&1',
    'git status 2>&1; git commit -m x',
    'if git commit -m x; then echo done; fi',
    'if git status; then git commit -m x; fi',
    'time git commit -m x',
    'git commit -m "> quoted"',
    "git commit -F - <<'EOF' && git push\nIt's text\nEOF",
    'git commit -F msg.txt > out.txt',
    "git commit -m @'\nTitle; \"quoted\"\n\nrm -rf it's\n'@",
    'git commit -m "$(cat <<\'EOF\'\nIt\'s "quoted"; done\nEOF\n)"',
    'git commit -m x; git push; npm run build',
  ])('reads a plain commit: %s', (line) => {
    expect(readCommit(line)).toMatchObject({ steps: [], all: false });
  });

  it('keeps the order of cd and git add before the commit', () => {
    expect(readCommit('cd "../other one"; git add a.ts b.ts; if ($?) { git commit -m x }')).toMatchObject({
      steps: [{ cd: '../other one' }, { add: ['a.ts', 'b.ts'] }],
    });
  });

  it('leaves redirections out of the git add arguments', () => {
    expect(readCommit('git add -A 2>$null; git add b.ts > out.txt 2>&1; git commit -m x')).toMatchObject({
      steps: [{ add: ['-A'] }, { add: ['b.ts'] }],
    });
  });

  it('keeps the options that choose the repository', () => {
    expect(readCommit('git -C ../wt commit -m x')).toMatchObject({ globals: ['-C', '../wt'] });
  });

  it.each(['git commit -am x', 'git commit -a -m x', 'git commit --all -m x', 'git commit -qam "x"'])('sees -a in: %s', (line) => {
    expect(readCommit(line)).toMatchObject({ all: true });
  });

  it('does not take a message for an option', () => {
    expect(readCommit('git commit -m "-a"')).toMatchObject({ all: false });
    expect(readCommit('git commit -mall')).toMatchObject({ all: false });
  });

  it.each([
    'Set-Content a.ts "x"; git commit -m x',
    'npm version patch && git commit -m x',
    'git checkout other -- a.ts; git commit -m x',
    'git commit -m x; git commit -m y',
    'git add -p; git commit -m x',
    'git commit a.ts -m x',
    'git commit -m x -- a.ts',
    'git commit -p',
    'git commit -m "open',
    "cat > msg.txt <<'EOF' && git commit -F msg.txt\nIt's text\nEOF",
    'bash -c "git commit -m x"',
    'cmd /c git commit -m x',
  ])('blocks what cannot be checked beforehand: %s', (line) => {
    expect(readCommit(line)?.block).toBeTruthy();
  });
});
