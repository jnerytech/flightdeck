/**
 * Issue #5291: what one shell command segment runs, read from its words: the program past its wrappers,
 * keywords, groups and redirections, and whether that program is the Flightdeck CLI. Pure: `shell-call.ts` and
 * the risk rules in `risk.ts` ask here what a segment runs.
 */
import { Scan } from "./scan.ts";
import { stepQuote } from "./shell-words.ts";

/** A prefix assignment (`A=1`, `A+=1`, `A[0]=1`): it comes before the program and is not it. */
const ASSIGNMENT = /^\w+(?:\[[^\]]*\])?\+?=/;

/** What may come before the program and is not it, and how many words each takes after its options. */
interface Wrapper {
  /** Options that take the next word as their value (`timeout -s KILL`). */
  valued: readonly string[];
  /** Words that are not options and still are not the program (`timeout`'s duration). */
  positional: number;
}
const NONE: Wrapper = { valued: [], positional: 0 };
const WRAPPERS = new Map<string, Wrapper>([
  ["command", NONE],
  ["nohup", NONE],
  ["builtin", NONE],
  ["setsid", NONE],
  ["busybox", NONE],
  ["unbuffer", NONE],
  ["time", { valued: ["-f", "-o", "--format", "--output"], positional: 0 }],
  ["exec", { valued: ["-a"], positional: 0 }],
  ["env", { valued: ["-u", "-C", "-P", "--unset", "--chdir", "--default-signal"], positional: 0 }],
  [
    "xargs",
    {
      valued: [
        "-I",
        "-n",
        "-P",
        "-L",
        "-s",
        "-d",
        "-E",
        "-a",
        "--max-args",
        "--max-procs",
        "--arg-file",
        "--delimiter",
        "--max-lines",
        "--max-chars",
        "--eof",
      ],
      positional: 0,
    },
  ],
  ["timeout", { valued: ["-s", "-k", "--signal", "--kill-after"], positional: 1 }],
  ["nice", { valued: ["-n", "--adjustment"], positional: 0 }],
  ["ionice", { valued: ["-c", "-n", "-p", "-P", "-u", "--class", "--classdata"], positional: 0 }],
  ["stdbuf", { valued: ["-i", "-o", "-e"], positional: 0 }],
  ["chrt", { valued: [], positional: 1 }],
  ["taskset", { valued: [], positional: 1 }],
  ["flock", { valued: ["-w", "-E", "--timeout", "--conflict-exit-code"], positional: 1 }],
  ["watch", { valued: ["-n", "-d", "--interval"], positional: 0 }],
  ["strace", { valued: ["-o", "-e", "-p", "-s", "-u", "-E"], positional: 0 }],
]);
/** Programs that run the rest of their line as another command, with other rights (`sudo` is the same). */
const ELEVATORS = new Set(["sudo", "doas"]);
/** Words that start a command and are not it: `then fd ...`, `! fd ...`, `{ fd ...`. */
const KEYWORDS = new Set([
  "if",
  "then",
  "elif",
  "else",
  "do",
  "while",
  "until",
  "!",
  "{",
  "}",
  "(",
  ")",
]);

/** A word as a program name: no quotes, no folder, no `\` alias escape, no `.exe`, `.cmd` or `.ps1`, lowercase. */
export const program = (word: string) =>
  (word.replace(/["']/g, "").split(/[\\/]/).at(-1) as string)
    .toLowerCase()
    .replace(/\.(exe|cmd|ps1)$/, "");

/** A word that starts with a brace expansion (`{f..f}d`, `{a,b}`): bash opens a group only with a bare `{`. */
const BRACE_EXPANSION = /^\{[^{}\s]*\}/;

/** A group or a substitution opens the word (`(fd`, `$(fd`, a backtick) or closes it (`on)`, `}`); `{}` is xargs's own. */
const OPENERS = ["$(", "<(", ">(", "(", "{", "`"];
const openerOf = (text: string) => OPENERS.find((opener) => text.startsWith(opener));
const opened = (word: string) => {
  if (word === "{}") return word;
  let rest = word;
  // One opener at a time, so a `(` in front of a brace range does not take the `{` with it (`({f..f}d x)`).
  for (
    let opener = openerOf(rest);
    opener !== undefined && !BRACE_EXPANSION.test(rest);
    opener = openerOf(rest)
  ) {
    rest = rest.slice(opener.length);
  }
  return rest;
};
const CLOSERS = ")}`";
/** The word without the closers at its end; a loop from the end, since a pattern for them backtracks over a long run (#3665). */
const closed = (word: string) => {
  if (word === "{}") return word;
  let end = word.length;
  while (end > 0 && CLOSERS.includes(word[end - 1] as string)) end--;
  return word.slice(0, end);
};

/** The index of the word that closes the quote a word at `at` leaves open (`X="a b"`, `-d ' '`), or `at` itself. */
function endOfQuote(words: string[], at: number): number {
  let open = "";
  for (let n = at; n < words.length; n++) {
    const word = words[n] as string;
    for (let i = 0; i < word.length; ) {
      const step = stepQuote(open, word, i);
      open = step.open;
      i = step.next;
    }
    if (open === "") return n === at ? at : n;
  }
  return at;
}

/** A redirection that takes the next word as its target (`>`, `2>>`, `&>`, `<`): both words are no part of the command. */
const REDIRECT_OPERATOR = /^(?:\d*(?:>>?|<|>&)|&>>?)$/;
/** A redirection that is one word (`>/dev/null`, `2>&1`, `<in`), or glued to the program (`fd>/dev/null`). */
const redirectStart = /[<>]/;

/** The words of a segment without its redirections: they come anywhere, even before the program. */
function withoutRedirections(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as string;
    if (REDIRECT_OPERATOR.test(word)) i++;
    else if (/^\d*[<>]|^&>/.test(word)) continue;
    else out.push(redirectStart.test(word) ? (word.split(redirectStart)[0] as string) : word);
  }
  return out;
}

/** What follows a function definition (`f() {`, `function f {`) or a `case` arm (`case x in a) cmd`), or the words as they are. */
function afterLabel(words: string[]): string[] {
  const first = program(words[0] ?? "");
  if (first === "function") return words.slice(2);
  if (/^[\w.-]+\(\)\{?$/.test(words[0] ?? "")) return words.slice(1);
  if (first !== "case") return words;
  const arm = words.findIndex((w, i) => i > words.indexOf("in") && w.endsWith(")"));
  return !words.includes("in") || arm < 0 ? words : words.slice(arm + 1);
}

/** Where the program of a segment starts, past what may come before it: the keywords, groups and wrappers. */
function programStart(words: string[]): { at: number; sudo: boolean; xargs: boolean } {
  let at = 0;
  let sudo = false;
  let xargs = false;
  while (at < words.length) {
    const word = words[at] as string;
    const name = program(word);
    const wrapper = WRAPPERS.get(name);
    if (name === "xargs") xargs = true;
    if (ELEVATORS.has(name)) sudo = true;
    else if (KEYWORDS.has(word) || word === "") {
      // a keyword or a bare group bracket in front of the command: nothing to read
    } else if (ASSIGNMENT.test(word)) {
      at = endOfQuote(words, at);
    } else if (wrapper) {
      at = skipWrapper(words, at, wrapper);
      continue;
    } else break;
    at++;
  }
  return { at, sudo, xargs };
}

/** The index past a wrapper at `at`: its options, their values and its own words. */
function skipWrapper(words: string[], at: number, wrapper: Wrapper): number {
  let i = at + 1;
  while (i < words.length) {
    const word = words[i] as string;
    if (word === "--") {
      i++;
      break;
    }
    if (word === "-") i++;
    else if (!word.startsWith("-")) break;
    else i = wrapper.valued.includes(word) ? endOfQuote(words, i + 1) + 1 : i + 1;
  }
  let positional = wrapper.positional;
  while (positional > 0 && i < words.length && !ASSIGNMENT.test(words[i] as string)) {
    i++;
    positional--;
  }
  return i;
}

/** What one segment runs: the program, its arguments, whether `sudo` is in front, and whether the program is a variable. */
export interface Invocation {
  prog: string;
  args: string[];
  sudo: boolean;
  unresolved: boolean;
  /** The line is run by `xargs`, which appends what it reads from its input to the arguments: they may hold a noun or a verb. */
  xargs?: boolean;
  /** The program word is an expansion that may become the CLI (`f[d]`, `fd${IFS}persona`): what it runs cannot be read. */
  hidden?: boolean;
}

/** Programs that read or run what a pipe hands them, or text given with `-c`. */
export const SHELLS = new Set([
  "sh",
  "bash",
  "zsh",
  "dash",
  "ksh",
  "csh",
  "tcsh",
  "fish",
  "pwsh",
  "powershell",
  "cmd",
  "su",
  "iex",
  "invoke-expression",
]);

/** The names `scripts/build-daemon.ts` gives the compiled daemon, one per target. */
const COMPILED_CLI = ["linux", "windows"].flatMap((os) =>
  ["x64", "arm64"].map((cpu) => `flightdeckd-${os}-${cpu}`),
);
const CLI_PROGRAMS = ["fd", "flightdeckd", "bin.ts", ...COMPILED_CLI];
/** What a glob may expand to: the names above, and the launchers `program()` strips the suffix of. */
const CLI_FILES = CLI_PROGRAMS.flatMap((name) => ["", ".exe", ".cmd", ".ps1"].map((s) => name + s));

/** The longest program word that `mayBeCli` matches against the CLI's names. */
const MAX_GLOB_WORD = 64;

/** A program word that is one variable, which `invocations` reads as any program (`invocations` cuts the closing brace off `${BIN}`). */
const BARE_VARIABLE = /^\$\{?\w+\}?$/;

/** The end of the bracket expression that opens at `at` (`[ab]`, `[!a-c]`, `[[:lower:]]`), or -1 when it never closes. */
function endOfBrackets(pattern: string, at: number): number {
  let i = at + 1;
  if ("!^".includes(pattern.charAt(i))) i++;
  if (pattern.charAt(i) === "]") i++;
  while (i < pattern.length) {
    if (pattern.startsWith("[:", i)) {
      const close = pattern.indexOf(":]", i + 2);
      i = close >= 0 ? close + 2 : i + 1;
    } else if (pattern.charAt(i) === "]") return i;
    else i++;
  }
  return -1;
}

/** The glob as tokens: `*`, `?` (a bracket expression is one), or `=` and a character that stands for itself. */
function globTokens(pattern: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < pattern.length) {
    const c = pattern.charAt(i);
    const end = c === "[" ? endOfBrackets(pattern, i) : -1;
    if (end >= 0) {
      tokens.push("?");
      i = end + 1;
    } else {
      tokens.push(c === "*" || c === "?" ? c : `=${c}`);
      i++;
    }
  }
  return tokens;
}

/**
 * Whether the shell's glob `pattern` (`*`, `?`, one bracket expression as one character) may match all of `name`.
 * No RegExp: the classic two-pointer walk takes time in the product of the two lengths, however many `*` it holds.
 */
function globMatches(pattern: string, name: string): boolean {
  const tokens = globTokens(pattern);
  let t = 0;
  let n = 0;
  let star = -1;
  let resume = 0;
  while (n < name.length) {
    const token = tokens[t];
    if (token === "*") {
      star = t++;
      resume = n;
    } else if (token === "?" || token === `=${name.charAt(n)}`) {
      t++;
      n++;
    } else if (star >= 0) {
      t = star + 1;
      n = ++resume;
    } else return false;
  }
  while (tokens[t] === "*") t++;
  return t === tokens.length;
}

/**
 * Whether a program word the shell expands (`f[d]`, `fl*htdeckd`, `f{d,d}`, `f{d..d}`, `fd${IFS}persona`) may become
 * the CLI (#3559). A glob or a brace list is matched against the CLI's names; text after a `$` or a brace range is
 * anything, so only what stands before it is. A bracket that never closes is a plain character (`[ -f x ]`).
 */
function mayBeCli(word: string): boolean {
  // The longest CLI file name is under 30 characters. A longer word is matched in time that grows with the square of
  // its length, so one of many brackets or commas could stall the rules: it is read as a CLI it may expand to.
  if (word.length > MAX_GLOB_WORD) return true;
  const range = word.search(/\{[^{}]*\.\./);
  const open = [word.indexOf("$"), range].filter((i) => i >= 0);
  const cut = open.length > 0 ? Math.min(...open) : -1;
  const literal = cut < 0 ? word : word.slice(0, cut);
  const parts = literal.split(/[{},]/);
  // One brace list in the middle of the word, as bash expands it: prefix, each alternative, suffix (`{f,car}d`).
  const group = /^([^{]*)\{([^{}]*)\}(.*)$/.exec(literal);
  const listed = group ? (group[2] as string).split(",").map((a) => group[1] + a + group[3]) : [];
  const candidates =
    literal.includes("{") || literal.includes(",")
      ? [...parts, ...parts.slice(1).map((p) => parts[0] + p), ...listed]
      : [literal];
  return candidates.some((c) => CLI_FILES.some((name) => globMatches(cut < 0 ? c : `${c}*`, name)));
}

/** A program name that is the Flightdeck CLI (source, compiled or launcher), or a variable that may hold it. */
export const isCliProgram = (name: string) => CLI_PROGRAMS.includes(name) || name.includes("$");

/**
 * What a segment runs, past `sudo`, `env X=1`, `timeout 5`, a subshell or brace group, a redirection and the
 * like (#3499). A program that is a variable (`$FD`, `"${BIN}"`) cannot be resolved: it may be the CLI, a shell
 * or a wrapper, so it gives one reading for each, and the rest of the line is read as a command again.
 */
export function invocations(segment: string[], scan: Scan = new Scan(), chain = 0): Invocation[] {
  const words = scan.segment(segment, (raw) =>
    withoutRedirections(afterLabel(raw).map(closed).map(opened)).filter((w) => w !== ""),
  );
  if (!words) return [];
  const { at, sudo, xargs } = programStart(words);
  const fed = xargs ? { xargs: true } : {};
  const written = words[at] ?? "";
  const prog = program(written);
  const args = words.slice(at + 1);
  const expanded = /[$*?[{,]/.test(prog) && !BARE_VARIABLE.test(prog) && mayBeCli(prog);
  const hidden = expanded ? { hidden: true } : {};
  if (!prog.includes("$")) {
    if (expanded)
      return [{ prog: "flightdeckd", args, sudo, unresolved: false, ...hidden, ...fed }];
    // Outside quotes a backslash escapes the next character (`f\d` is `fd`), and `program` reads it as a folder:
    // the word without its backslashes is a second reading.
    const escaped = program(written.replaceAll("\\", ""));
    return escaped === prog
      ? [{ prog, args, sudo, unresolved: false, ...fed }]
      : [
          { prog, args, sudo, unresolved: false, ...fed },
          { prog: escaped, args, sudo, unresolved: false, ...fed },
        ];
  }
  const rest = scan.afterVariable(args);
  return [
    { prog: "flightdeckd", args: rest, sudo, unresolved: true, ...hidden, ...fed },
    { prog: "sh", args: rest, sudo, unresolved: true },
    ...(scan.chained(chain)
      ? invocations(rest, scan, chain + 1).map((i) => ({ ...i, sudo: i.sudo || sudo }))
      : []),
  ];
}
