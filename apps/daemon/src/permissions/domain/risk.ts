/**
 * Phase 13: the risk of a permission request, low, medium or high, by declared rules and no AI.
 * Every rule that applies is a candidate and the highest wins, so `risk.extraHigh` only adds.
 * Anything the rules do not know is medium, never low.
 */
import { join, resolve } from "node:path";
import { isInside } from "../../kernel/index.ts";
import { CONTROL_WRITE, redirectsToControlFile, writesControlFile } from "./control-write.ts";
import { DANGEROUS, hasFlag } from "./dangerous-risk.ts";
import { type Invocation, invocations, isCliProgram, SHELLS } from "./invocation.ts";
import { Scan, UNREADABLE } from "./scan.ts";
import { credential } from "./sensitive-paths.ts";
import { HIDDEN_VERB, hidesItsVerb, runnerHidesAVerb } from "./shell-call.ts";
import { shellWords, splitOutsideQuotes } from "./shell-words.ts";

export { credential };

export type RiskLevel = "low" | "medium" | "high";

export interface Risk {
  level: RiskLevel;
  reason: string;
  /** The tool reaches the network: never approved automatically. */
  network: boolean;
}

export interface RiskOptions {
  allowedRoots: readonly string[];
  /** The user's home, for `~` and the credential paths. */
  home: string;
  /** Regexes of shell commands that are high on top of the built-in rules (`risk.extraHigh`). */
  extraHigh?: readonly string[];
}

/** Whether a `risk.extraHigh` pattern compiles. */
export function validRegex(source: string): boolean {
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
}

export const RANK: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2 };

type Candidate = [RiskLevel, string];

export const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);
export const READ_TOOLS: Record<string, string[]> = {
  Read: ["file_path"],
  Glob: ["path"],
  Grep: ["path"],
  LS: ["path"],
};
export const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
export const NETWORK_TOOLS = new Set(["WebFetch", "WebSearch"]);

/** Programs that talk to the network (beyond the spec: they never go automatic either). */
const NETWORK_PROGRAMS = new Set([
  "curl",
  "wget",
  "invoke-webrequest",
  "iwr",
  "invoke-restmethod",
  "irm",
  "ssh",
  "scp",
  "sftp",
  "rsync",
  "nc",
  "ncat",
  "telnet",
  "ftp",
]);
/** Redirection targets that go nowhere. */
const SINKS = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "nul", "$null"]);

/** One shell word: escaped characters, quoted parts and bare characters, glued together (#2496). */
const SHELL_WORD = String.raw`(?:\\.?|"[^"]*"|'[^']*'|[^\s;&|<>\\])+`;
/** `>`, `>>`, `&>`, `&>>`, `<>`, with a descriptor digit before the `>` (`2>`). */
const REDIRECT_OPERATOR = String.raw`&?\d?(?:>{1,2}|<>)`;
/**
 * A redirect: the operator, an optional `&` or `|` (`>&file`, `>|file`), then its target word. The
 * lookbehind (not a consumed character) lets a second adjacent redirect, `a>b>c`, match too, unless
 * the `>` before it is escaped.
 */
const REDIRECT = new RegExp(
  String.raw`(?<!(?<!\\)[<>])${REDIRECT_OPERATOR}([&|])?\s*(${SHELL_WORD})`,
  "g",
);

/** Phase 39: OpenCode's global folder (`~/.config/opencode`): a plugin written there runs code. */
function opencodeConfig(text: string): boolean {
  const parts = text.toLowerCase().replaceAll("\\", "/").split("/");
  return parts.some((p, i) => p === ".config" && parts[i + 1] === "opencode");
}

/**
 * Phase 40: the same test under the name the assistant's repo context uses (fase-39 exports
 * `credential` itself; both names stay, so the two phases merge without a conflict).
 */
export { credential as isCredentialPath };

/** The words of a command, without quotes, split also where a path cannot go on. */
const words = (command: string) => command.split(/[\s"'`;|&<>()=,]+/).filter((w) => w !== "");

/**
 * A backslash before a newline is a line continuation: bash reads the two lines as one (`.e\<LF>nv`
 * is `.env`). An escaped backslash, `\\<LF>`, is not one. This is a second reading, never a
 * replacement: a comment, `\<CR><LF>` and PowerShell end the line, so the text as written is judged
 * too (#2496).
 */
function joinContinuations(command: string): string {
  return command.replace(/(?<!\\)((?:\\\\)*)\\\r?\n/g, "$1");
}

/** Separate commands (`;`, `&&`, `||`, `|`, `&`, newlines), each as its words. */
function segments(command: string): string[][] {
  return command
    .split(/&&|\|\||[;|&\n]/)
    .map((s) =>
      s
        .trim()
        .split(/\s+/)
        .filter((w) => w !== ""),
    )
    .filter((s) => s.length > 0);
}

/** The git subcommand and its arguments, past `-C dir`, `-c k=v` and other global options. */
function gitCommand(args: string[]): { sub: string; rest: string[] } {
  let i = 0;
  while (i < args.length && (args[i] as string).startsWith("-")) {
    i += ["-C", "-c", "--git-dir", "--work-tree"].includes(args[i] as string) ? 2 : 1;
  }
  return { sub: args[i] ?? "", rest: args.slice(i + 1) };
}

/** The destructive git subcommands: a forced push, `reset --hard`, `clean -f`. */
function gitRisks(args: string[]): Candidate[] {
  const { sub, rest } = gitCommand(args);
  const force =
    hasFlag(rest, "f", ["--force"]) ||
    rest.some((a) => a.startsWith("--force-with-lease") || a.startsWith("+"));
  const out: Candidate[] = [];
  if (sub === "push" && force) out.push(["high", "git push forçado"]);
  if (sub === "reset" && rest.includes("--hard")) out.push(["high", "git reset --hard"]);
  if (sub === "clean" && hasFlag(rest, "f", ["--force"])) out.push(["high", "git clean -f"]);
  return out;
}

/** What one segment of a shell command adds, given whether a pipe feeds it: one reading for each program it may run. */
function segmentRisks(all: string[], piped: boolean, scan: Scan): Candidate[] {
  const segment = scan.within(all);
  const out = invocations(segment, scan).flatMap((call) => invocationRisks(call, piped, scan));
  // A process substitution (`cat <(fd card delete c1)`) runs a command of its own.
  segment.forEach((word, i) => {
    if (/^[<>]\(/.test(word) && scan.reread())
      out.push(...segmentRisks([word.slice(2), ...segment.slice(i + 1)], false, scan));
  });
  return out;
}

function invocationRisks(call: Invocation, piped: boolean, scan: Scan): Candidate[] {
  const { prog, args, sudo } = call;
  const out: Candidate[] = [];
  // A command is charged when it is read; the readings a variable program multiplies are charged each.
  if (call.unresolved && !scan.spend(args.length)) return out;
  if (sudo) out.push(["high", "sudo"]);
  if (
    call.hidden ||
    (isCliProgram(prog) && hidesItsVerb(args, call.unresolved, call.xargs)) ||
    runnerHidesAVerb(prog, args, call.xargs)
  )
    out.push(["high", HIDDEN_VERB]);
  if (piped && SHELLS.has(prog)) out.push(["high", `pipe para ${prog}`]);
  for (const rule of DANGEROUS) {
    if (rule.when(prog, args)) out.push(["high", rule.reason(prog)]);
  }
  if (prog === "git") out.push(...gitRisks(args));
  // A shell given text (`sh -c '$FD card delete c1'`) runs it as a command line of its own (#3499).
  const text = shellText(prog, args);
  if (text !== undefined && scan.reread()) out.push(...statementRisks(text, scan));
  // `find -exec <command> ;` runs the command for each file.
  if (prog === "find") out.push(...execRisks(args, scan));
  return out;
}

/** The commands `find` runs with `-exec`, `-execdir` or `-ok`, up to their `;` or `+`. */
function execRisks(args: string[], scan: Scan): Candidate[] {
  const out: Candidate[] = [];
  args.forEach((arg, i) => {
    if (!["-exec", "-execdir", "-ok", "-okdir"].includes(arg) || !scan.reread()) return;
    const end = args.findIndex((a, j) => j > i && [";", String.raw`\;`, "+"].includes(a));
    out.push(...segmentRisks(args.slice(i + 1, end < 0 ? undefined : end), false, scan));
  });
  return out;
}

/** A shell's "run this text" flag: `-c` or any letters with a c in them after a dash (`-lc`, `-Command`), or `/c`; any case. */
const isCommandFlag = (arg: string) => hasFlag([arg], "c", ["/c"]);

/** The text a shell is told to run with `-c`, `-lc`, `-Command` or `/c`, without its outer quotes; none otherwise. */
function shellText(prog: string, args: string[]): string | undefined {
  if (!SHELLS.has(prog) || ["iex", "invoke-expression"].includes(prog)) return undefined;
  const flag = args.findIndex(isCommandFlag);
  if (flag < 0) return undefined;
  return args
    .slice(flag + 1)
    .join(" ")
    .replace(/^["']|["']$/g, "");
}

/** What each command of a shell line adds: a pipe hands its output to the next command, so a part knows if it is fed. */
function statementRisks(command: string, scan: Scan): Candidate[] {
  const out: Candidate[] = [];
  const read = (
    statements: string[],
    pipes: (statement: string) => string[],
    cut: (part: string) => string[][],
  ) => {
    for (const statement of statements) {
      pipes(statement).forEach((part, i) => {
        for (const segment of cut(part)) out.push(...segmentRisks(segment, i > 0, scan));
      });
    }
  };
  // Read twice: cut at every separator, which cannot miss a command that follows one, and cut only outside
  // quotes, which keeps a quoted value that holds a separator (`fd --prompt "a;b" session create`) from
  // cutting the verb off its program (#3514).
  read(
    command.split(/&&|\|\||[;\n]|(?<![<>])&(?!>)/),
    (statement) => statement.split("|"),
    segments,
  );
  read(
    splitOutsideQuotes(command, ["&&", "||", ";", "&", "\n"]),
    (statement) => splitOutsideQuotes(statement, ["|"]),
    (part) => [shellWords(part)].filter((s) => s.length > 0),
  );
  return out;
}

/** An MCP tool from any server: a free command with a secret and a discarded card are high risk. */
function mcpCandidates(toolName: string, input: Record<string, unknown>): Candidate[] {
  // Phase 17: a command Claude wrote, with a secret in its environment, from any server.
  if (toolName.endsWith("__run_with_secret")) {
    return [["high", "comando livre com segredo no ambiente"]];
  }
  // A session throwing its own card away: the worktree and the branch go with it.
  if (toolName.endsWith("__finish_card") && input.outcome === "discard") {
    return [["high", "descarta o card, a worktree e a branch"]];
  }
  return /delete|drop|destroy/i.test(toolName)
    ? [["high", "ferramenta MCP destrutiva"]]
    : [["medium", "ferramenta MCP"]];
}

/** A shell tool's `command` that is there but is not text: nothing in it can be judged. */
const oddCommand = (input: Record<string, unknown>) =>
  input.command !== undefined && input.command !== null && typeof input.command !== "string";

export class RiskClassifier {
  private readonly extra: RegExp[];

  constructor(readonly opts: RiskOptions) {
    this.extra = (opts.extraHigh ?? []).map((source) => new RegExp(source, "i"));
  }

  classify(toolName: string, input: Record<string, unknown>, cwd: string): Risk {
    const candidates = this.candidates(toolName, input, cwd);
    const [first, ...rest] = candidates as [Candidate, ...Candidate[]];
    const [level, reason] = rest.reduce((a, b) => (RANK[b[0]] > RANK[a[0]] ? b : a), first);
    return { level, reason, network: this.network(toolName, input) };
  }

  private readCandidates(
    toolName: string,
    fields: readonly string[],
    text: (key: string) => string,
    cwd: string,
  ): Candidate[] {
    const paths = fields.map((f) => text(f) || cwd);
    // Glob's pattern names files; Grep's searches their contents, so only its `glob` counts.
    const patterns = [toolName === "Glob" ? text("pattern") : "", text("glob")].filter(
      (p) => p !== "",
    );
    if ([...paths, ...patterns].some(credential)) return [["high", "caminho de credencial"]];
    return paths.every((p) => this.allowed(p, cwd))
      ? [["low", "leitura dentro do projeto"]]
      : [["medium", "leitura fora do cwd e de allowedRoots"]];
  }

  private candidates(toolName: string, input: Record<string, unknown>, cwd: string): Candidate[] {
    const text = (key: string) => (typeof input[key] === "string" ? (input[key] as string) : "");
    if (SHELL_TOOLS.has(toolName)) {
      // A shell tool's command that is there but not text cannot be read, so a person decides.
      if (oddCommand(input)) return [["high", "the command is not text"]];
      return this.shellCandidates(text("command"), cwd, toolName === "PowerShell");
    }
    if (toolName === "TodoWrite") return [["low", "lista de tarefas"]];
    const fields = READ_TOOLS[toolName];
    if (fields) return this.readCandidates(toolName, fields, text, cwd);
    if (WRITE_TOOLS.has(toolName)) {
      // A call that names both keys is judged by each path, and the stricter one wins (#2479).
      const named = [text("file_path"), text("notebook_path")].filter((p) => p !== "");
      // A path key that is there but is not text cannot be judged, so a person decides (#2484).
      const odd = ["file_path", "notebook_path"].some(
        (key) => input[key] !== undefined && input[key] !== null && typeof input[key] !== "string",
      );
      const out = (named.length > 0 ? named : [""]).map((path): Candidate => {
        if (credential(path)) return ["high", "escrita em caminho de credencial"];
        if (opencodeConfig(path)) return ["high", "writes OpenCode's configuration"];
        if (writesControlFile(path, cwd, this.opts.allowedRoots, this.opts.home))
          return ["high", CONTROL_WRITE];
        return this.allowed(path, cwd)
          ? ["medium", "escrita dentro do projeto"]
          : ["high", "escrita fora do cwd e de allowedRoots"];
      });
      if (odd) out.push(["high", "the path is not text"]);
      return out;
    }
    if (NETWORK_TOOLS.has(toolName)) return [["medium", "acessa a rede"]];
    // Phase 39: an OpenCode tool the normalizer could not map (Code Mode, another MCP server).
    if (toolName.startsWith("opencode:"))
      return [["high", "an OpenCode tool Flightdeck does not know"]];
    if (toolName.startsWith("mcp__")) return mcpCandidates(toolName, input);
    return [["medium", "ferramenta que o classificador não conhece"]];
  }

  /** The command as written, and as a shell that joins continuation lines reads it. */
  private shellCandidates(command: string, cwd: string, powershell: boolean): Candidate[] {
    const joined = joinContinuations(command);
    const written = this.shell(command, cwd);
    const out = joined === command ? written : [...written, ...this.shell(joined, cwd)];
    // PowerShell's backslash is a path separator and its escape is the backtick (#3559): the line is read once more
    // with the two swapped, so `"C:\work\" persona remove qa` does not read as one open string.
    const swapped = command.replaceAll("\\", "/").replaceAll("`", "\\");
    return powershell && swapped !== command ? [...out, ...this.shell(swapped, cwd)] : out;
  }

  private shell(command: string, cwd: string): Candidate[] {
    const out: Candidate[] = [["medium", "comando de shell"]];
    const scan = new Scan();
    if (scan.tooLong(command)) return [...out, ["high", UNREADABLE]];
    const read = statementRisks(command, scan);
    // The first high reason wins a tie, so a line the rules could not finish reading says so first (#3593).
    if (scan.spent) out.push(["high", UNREADABLE]);
    out.push(...read);
    if (/\$\(|`/.test(command)) out.push(["high", "substituição de comando"]);
    if (/(^|\s)-encodedcommand(\s|$)/i.test(command)) out.push(["high", "-EncodedCommand"]);
    if (/\bbase64\b[^|;&\n]*\s(-d|-D|--decode)\b[^|;&\n]*\|/.test(command)) {
      out.push(["high", "base64 -d em pipe"]);
    }
    // A second adjacent redirect, `a>b>c`, matches too (a lookbehind), unless that first `>` is escaped.
    for (const match of command.matchAll(REDIRECT)) out.push(...this.redirectRisks(match, cwd));
    if (words(command).some(credential)) out.push(["high", "caminho de credencial"]);
    if (words(command).some(opencodeConfig)) out.push(["high", "writes OpenCode's configuration"]);
    if (this.extra.some((re) => re.test(command))) out.push(["high", "padrão de risk.extraHigh"]);
    return out;
  }

  /**
   * The risk of one redirection: `>`, `>>`, `&>`, `&>>`, `>&file`, `>|file` and `<>file`; `>&2` and `>&-` copy or
   * close a descriptor. The target is one shell word: quoted and bare parts glued together (#2496).
   */
  private redirectRisks(match: RegExpMatchArray, cwd: string): Candidate[] {
    const word = match[2] as string;
    const target = word.replace(/["']/g, "");
    if (match[1] === "&" && /^(\d+-?|-)$/.test(target)) return [];
    if (SINKS.has(target.toLowerCase())) return [];
    // A `>` that is only quoted text can start a match whose "quoted target" runs over a real
    // redirect further on; a quoted part with a shell operator in it is never a plain name.
    const spans = /"[^"]*[;&|<>\n]|'[^']*[;&|<>\n]/.test(word);
    if (
      spans ||
      /[$%{*?[]|^\(|^~(?![\\/]|$)|^!|^=\(/.test(target) ||
      !this.insideAny(target, cwd)
    ) {
      return [["high", "redirecionamento para fora do cwd"]];
    }
    return redirectsToControlFile(target, cwd, this.opts.home) ? [["high", CONTROL_WRITE]] : [];
  }

  private network(toolName: string, input: Record<string, unknown>): boolean {
    if (
      NETWORK_TOOLS.has(toolName) ||
      toolName.startsWith("mcp__") ||
      toolName.startsWith("opencode:")
    ) {
      return true;
    }
    if (!SHELL_TOOLS.has(toolName)) return false;
    // A command that is not text fails closed, as its level does (`candidates`).
    if (oddCommand(input)) return true;
    const command = typeof input.command === "string" ? input.command : "";
    return [command, joinContinuations(command)].some((text) => {
      const scan = new Scan();
      if (scan.tooLong(text)) return true;
      const uses = segments(text).some((segment) =>
        invocations(segment, scan).some(({ prog, args }) => {
          const sub = prog === "git" ? gitCommand(args).sub : "";
          return NETWORK_PROGRAMS.has(prog) || ["push", "pull", "fetch", "clone"].includes(sub);
        }),
      );
      // A line the rules gave up on may hide a program that uses the network (#3593).
      return uses || scan.spent;
    });
  }

  /** Inside the cwd or one of `allowedRoots`. */
  private allowed(path: string, cwd: string): boolean {
    return this.inside(path, cwd, this.opts.allowedRoots);
  }

  /**
   * A redirect target read three ways: as written, with `\` as a separator (Windows) and with `\`
   * as an escape (bash, where `\/etc/x` is `/etc/x`). Outside the cwd in any of them is outside.
   */
  private insideAny(target: string, cwd: string): boolean {
    return [target, target.replaceAll("\\", "/"), target.replaceAll("\\", "")].every((reading) =>
      this.inside(reading, cwd, []),
    );
  }

  private inside(path: string, cwd: string, roots: readonly string[]): boolean {
    const home = /^~(?=$|[\\/])/.test(path) ? join(this.opts.home, path.slice(1)) : path;
    const full = resolve(cwd, home);
    return [cwd, ...roots].some((root) => isInside(resolve(root), full));
  }
}
