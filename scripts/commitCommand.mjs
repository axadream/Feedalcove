// Reads a Bash or PowerShell command line and tells what a `git commit` in it would do. No side effects.

const SEPARATORS = new Set([';', '&', '|', '\n', '(', ')', '{', '}']);
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path']);
const COMMIT_OPTIONS_WITH_VALUE = new Set([
  '-m', '--message', '-F', '--file', '-C', '--reuse-message', '-c', '--reedit-message', '-t', '--template',
  '--author', '--date', '--fixup', '--squash', '--cleanup', '--trailer',
]);
const READ_ONLY_GIT = new Set(['status', 'diff', 'log', 'show', 'rev-parse', 'fetch']);
const CHANGE_DIRECTORY = new Set(['cd', 'chdir', 'pushd', 'set-location', 'sl', 'push-location']);
/** What is left of `if ($?) { ... }` and similar once the brackets are split off. */
const HARMLESS_WORDS = new Set(['if', 'then', 'fi', '$?']);
/** Words that may stand before a command without changing which command it is. */
const PREFIXES = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', 'time', 'env', 'command', 'exec', 'nohup', 'sudo']);
const SHELL = /^(?:.*[\\/])?(?:bash|sh|zsh|pwsh|powershell|cmd|wsl|eval|iex|invoke-expression)(?:\.exe)?$/i;
const LOOKS_LIKE_COMMIT = /\bgit\b[^;&|\n]*\bcommit\b/;

/** Splits a command line into simple commands, each a list of words. Null when a quote is left open. */
export function splitCommands(line) {
  const text = line
    .replace(/\r\n/g, '\n')
    // Texts passed as here-strings (PowerShell) or heredocs (Bash) may hold any character.
    .replace(/@'\n[\s\S]*?\n'@|@"\n[\s\S]*?\n"@/g, ' TEXT ')
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\W|$)/g, ' $3\n')
    // A line continued with a backslash or a backtick.
    .replace(/[\\`]\n/g, ' ');
  const commands = [];
  let words = [];
  let word = null;
  let quote = '';
  let quoted = false;
  let skipTarget = false;
  const endWord = () => {
    if (word === null) return;
    // Redirections (2>&1, > file) are not arguments; the target may be the next word.
    const redirection = quoted ? null : /^[\d*]?(?:>>?|<)(.*)$/.exec(word);
    if (redirection) skipTarget = redirection[1] === '';
    else if (skipTarget) skipTarget = false;
    else words.push(word);
    word = null;
    quoted = false;
  };
  const endCommand = () => {
    endWord();
    skipTarget = false;
    if (words.length > 0) commands.push(words);
    words = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (quote === '"' && (ch === '\\' || ch === '`') && text[i + 1] === '"') word += text[++i];
      else if (ch === quote) quote = '';
      else word += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      if (word === null) quoted = true;
      word ??= '';
    } else if (ch === '#' && word === null) {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
    } else if (ch === '&' && word?.endsWith('>')) word += ch;
    else if (SEPARATORS.has(ch)) endCommand();
    else if (/\s/.test(ch)) endWord();
    else word = (word ?? '') + ch;
  }
  if (quote) return null;
  endCommand();
  return commands;
}

/** `{ globals, name, args }` of a git command, or null when the words are not one. */
export function parseGit(words) {
  let start = 0;
  // FOO=1 git ..., $out = git ...
  while (/^\w+=/.test(words[start] ?? '') || PREFIXES.has(words[start])) start++;
  if (/^\$[\w:]+$/.test(words[start] ?? '') && words[start + 1] === '=') start += 2;
  if (!/^(?:.*[\\/])?git(?:\.exe)?$/i.test(words[start] ?? '')) return null;
  let i = start + 1;
  while (words[i]?.startsWith('-')) i += GIT_OPTIONS_WITH_VALUE.has(words[i]) ? 2 : 1;
  return { globals: words.slice(start + 1, i), name: words[i] ?? '', args: words.slice(i + 1) };
}

/** Whether the commit also takes changes that are not staged (-a); null when it names files or picks parts itself. */
function takesAll(args) {
  let all = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') return i + 1 < args.length ? null : all;
    else if (COMMIT_OPTIONS_WITH_VALUE.has(arg)) i++;
    else if (arg === '--all') all = true;
    else if (arg === '--patch' || arg === '--interactive' || arg.startsWith('--pathspec-from-file')) return null;
    else if (arg.startsWith('--')) continue;
    else if (arg.startsWith('-')) {
      // Short options in one word: -am "text", -m"text".
      const letters = arg.slice(1);
      const valueAt = letters.search(/[mFCct]/);
      const flags = valueAt === -1 ? letters : letters.slice(0, valueAt);
      if (flags.includes('a')) all = true;
      if (flags.includes('p')) return null;
      if (valueAt === letters.length - 1 && valueAt !== -1) i++;
    } else return null;
  }
  return all;
}

/**
 * Null: no commit in this command. `{ block }`: a commit that cannot be checked beforehand, with the
 * reason. Otherwise the steps before the commit (`cd` targets and `git add` arguments) and its options.
 */
export function readCommit(line) {
  const commands = splitCommands(line);
  if (commands === null) {
    return LOOKS_LIKE_COMMIT.test(line) ? { block: 'the command could not be read (open quote)' } : null;
  }
  if (commands.some((words) => SHELL.test(words[0]) && LOOKS_LIKE_COMMIT.test(words.join(' ')))) {
    return { block: 'it runs inside another shell' };
  }
  const gits = commands.map(parseGit);
  const at = gits.findIndex((git) => git?.name === 'commit');
  if (at === -1) return null;
  if (gits.slice(at + 1).some((git) => git?.name === 'commit')) {
    return { block: 'it holds more than one commit' };
  }

  const steps = [];
  for (const [i, words] of commands.slice(0, at).entries()) {
    const git = gits[i];
    if (git?.name === 'add' && !git.args.some((a) => /^(-[a-zA-Z]*[pie]|--patch|--interactive|--edit)$/.test(a))) {
      steps.push({ add: git.args, globals: git.globals });
    } else if (git && READ_ONLY_GIT.has(git.name)) continue;
    else if (CHANGE_DIRECTORY.has(words[0].toLowerCase()) && words.length > 1) steps.push({ cd: words.at(-1) });
    else if (words.every((w) => HARMLESS_WORDS.has(w))) continue;
    else return { block: `"${words.slice(0, 3).join(' ')}" runs before the commit and may change files after the check` };
  }

  const { globals, args } = gits[at];
  const all = takesAll(args);
  if (all === null) return { block: 'it names files or picks parts itself; stage them with git add first' };
  return { steps, globals, all };
}
