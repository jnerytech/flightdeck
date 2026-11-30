/**
 * Issue #3499: a shell command read as the program it runs and its arguments, and the Flightdeck CLI
 * as one of those programs. Pure: the risk rules in `risk.ts` ask here what a line runs of the CLI: its words,
 * its verb and the runners that launch it. What a segment runs is read in `invocation.ts`, how the shell cuts text in `shell-words.ts`.
 */
import { isCliProgram, program, SHELLS } from "./invocation.ts";
import { EXPANDS, isExpanded, shellReadings, shellWords, unquoted } from "./shell-words.ts";
import { VERB_NOUNS } from "./verb-nouns.ts";

/** The options of `fd` that take a value, which can stand before the command (`fd --project p card
 * discard c1`). A test keeps this list equal to the parser's, which this domain cannot import. */
export const OPTIONS_WITH_VALUE = [
  "--message",
  "--position",
  "--title",
  "--estimate",
  "--validation-note",
  "--spec-path",
  "--blocked-by",
  "--session",
  "--host",
  "--fingerprint",
  "--field",
  "--max-rounds",
  "--check-timeout-min",
  "--mode",
  "--budget-usd",
  "--max-turns",
  "--max-failures",
  "--daily-usd",
  "--check-rounds",
  "--check-env",
  "--check-loop-default",
  "--drift-allow",
  "--alias",
  "--address",
  "--user",
  "--port",
  "--auth",
  "--secret-ref",
  "--jump",
  "--description",
  "--language",
  "--prompt",
  "--up-to",
  "--open",
  "--workflow",
  "--variant",
  "--workers",
  "--worker",
  "--coordinator",
  "--check",
  "--goal",
  "--persona",
  "--rounds",
  "--max-parallel-runs",
  "--scope",
  "--name",
  "--body",
  "--body-file",
  "--model",
  "--effort",
  "--tools",
  "--permission-mode",
  "--icon",
  "--hash",
  "--confirm-hash",
  "--accept-command",
  "--base-branch",
  "--pr-provider",
  "--setup-script",
  "--prompt-template",
  "--auto-approve",
  "--default-hours",
  "--persona-subagents",
  "--plugin-scope",
  "--parts",
  "--map",
  "--side",
  "--lines",
  "--template",
  "--digests",
  "--depth",
  "--root",
  "--issue",
  "--limit",
  "--out",
  "--from",
  "--to",
  "--cwd",
  "--project-key",
  "--origin",
  "--kind",
  "--path",
  "--file",
  "--expected-hash",
  "--cursor",
  "--folders",
  "--launch",
  "--url",
  "--token",
  "--last",
  "--hours",
  "--days",
  "--team",
  "--with-host",
  "--status",
  "--policy-file",
  "--unpause",
  "--requester",
  "--purpose",
  "--action",
  "--tag",
  "--run",
  "--text",
  "--select",
  "--terminal",
  "--value",
  "--risk",
  "--outcome",
  "--approval",
  "--at",
  "--dir",
  "--project",
  "--project-path",
  "--query",
  "--param",
  "--config",
  "--runtime",
  "--card",
  "--period",
  "--window",
  "--limit-usd",
  "--limit-pct",
  "--id",
  "--resume",
  "--cols",
  "--rows",
  "--automation",
  "--max-runs",
  "--external-authors",
  "--definition-file",
  "--secret-ids",
  "--digest",
  "--branch",
  "--remote",
  "--repo",
];
/** The same list, for the lookup: the list stays an array so a test can compare it with the parser's. */
const VALUE_OPTIONS = new Set(OPTIONS_WITH_VALUE);

/**
 * Whether the CLI's command or verb is a word the shell expands before it runs (#3559): `$V`, `$'\x72emove'`,
 * `rem[o]ve`, `{remove,list}`. No reading of such a line says which verb it is, so it is read as high risk. The
 * command is checked unless the program itself is unresolved (`$EDITOR $FILE` is anything); the second word only
 * for a command that has verbs, since for the others it is an argument (`fd send $SID hello`).
 * (Braces are already cut off the word by `invocations`, which leaves the comma or the dots of the expansion.)
 * `fed` is a line that `xargs` runs (#3570).
 */
export function hidesItsVerb(args: string[], unresolved: boolean, fed = false): boolean {
  return shellReadings(args).some((own) => {
    const [command, verb] = flightdeckWords(own);
    // Behind `xargs` the words its input gives follow the ones written: a line that stops short of its verb is
    // finished by them (`echo persona remove qa | xargs fd`), or raised by a flag (`echo --force | xargs fd history resume s` or `fd backup --out x`,
    // `echo --confirm | xargs fd mcp test p s`, `echo --confirm | xargs fd workflow resume r`, `echo delete t --confirm | xargs fd harness templates`).
    const unfinished =
      fed &&
      (command === undefined ||
        (VERB_NOUNS.has(command) && verb === undefined) ||
        command === "backup" ||
        (command === "history" && verb === "resume") ||
        (command === "mcp" && verb === "test") ||
        (command === "workflow" && verb === "resume") ||
        (command === "harness" && verb === "templates"));
    return (
      unfinished ||
      (!unresolved && isExpanded(command)) ||
      (VERB_NOUNS.has(command ?? "") && isExpanded(verb))
    );
  });
}

/** The words of a CLI line that `flightdeckWords` reads: the rules read a noun, a verb and one or two words more. */
const MAX_CLI_WORDS = 6;

/**
 * The words of `fd` or `flightdeckd` that are not options nor an option's value (`--config <file>`, `--json`).
 * The parser reads `flightdeckd fd <command>` as `flightdeckd <command>`, so one leading `fd` is no word (#3566); a
 * second one stays, since the parser sends `fd fd` to claude, and a later one is an argument. A `start` that another
 * word follows is no word either (#3780).
 */
export function flightdeckWords(args: string[], from = 0): string[] {
  const words: string[] = [];
  for (let i = from; i < args.length && words.length < MAX_CLI_WORDS; i++) {
    const arg = args[i] as string;
    if (VALUE_OPTIONS.has(arg)) i++;
    else if (!arg.startsWith("-")) words.push(arg);
  }
  const named = words[0] === "fd" ? words.slice(1) : words;
  // `start` is the parser's default command, so a command typed after it still runs (`fd start update apply`, #3780).
  return named[0] === "start" && named.length > 1 ? named.slice(1) : named;
}

/** Whether the word at `i` of a runner's text starts the CLI: its name, or the `start` script that runs `bin.ts` (`bun start`, `bun run [options] start`, `bun --cwd "my dir" start`: after an option or an expansion that opens the text, whose value is not told apart from the script, #3566, #3718). */
export const startsCli = (words: string[], i: number) =>
  isCliProgram(program(words[i] ?? "")) ||
  (words[i] === "start" &&
    (i === 0 ||
      /(?:^-)|(?:[$`*?[{])/.test(words[0] ?? "") ||
      (words.indexOf("run") + 1 || Infinity) <= i));

/** The programs that can run the CLI for a session: a runtime or a shell given the text. */
export const RUNNERS = ["bun", "bunx", "npx", "node", ...SHELLS];

/** A runner's text read two ways, high when either says so: cut on blanks, and a quoted argument as its shell cuts it (#3712). */
function runnerReadings(args: string[]): string[][] {
  const cut = (a: string) => unquoted(a).split(/\s+/);
  const shell = (a: string) => {
    const dq = /^"([\s\S]*)"$/.exec(a)?.[1]?.replace(/\\(["\\$`])/g, "$1");
    const text = dq ?? /^'([\s\S]*)'$/.exec(a)?.[1];
    return text === undefined ? cut(a) : shellWords(text).map(unquoted);
  };
  return [args.flatMap(cut).filter(Boolean), args.flatMap(shell).filter(Boolean)];
}

/**
 * Whether a command line runs the CLI with words that `matches` accepts, as the CLI itself, or under a
 * runtime or a shell (`bun bin.ts`, `bash -c`). Each CLI program in the text starts its own command: a
 * word of another command is no verb of it, so `fd send fd-qa "ssh remove"` is not one. `matches` gets the
 * command's words and, as a second argument, its own arguments.
 */
export function runsFlightdeckWords(
  prog: string,
  args: string[],
  matches: (words: string[], own: string[]) => boolean,
): boolean {
  if (isCliProgram(prog))
    return shellReadings(args).some((own) => matches(flightdeckWords(own), own));
  if (!RUNNERS.includes(prog)) return false;
  // A runner is given the text of a command, not its words, so a word the shell expands (`$X`, `*`, `{a,b}`) is marked
  // here as `readArguments` marks it for the CLI itself: a rule reads it as unknown, not as the word it looks like.
  return runnerReadings(args).some((reading) => {
    const words = reading.map((w) => (/[$`*?[{]/.test(w) ? w + EXPANDS : w));
    // A rule that declares exactly one parameter reads no words of its own, so it is not given a copy of the text after
    // each start: the copies are quadratic in the text, once per rule (a line of 2000 starts took 4 s on a loaded Pi,
    // #4317). Any other shape (two parameters, a rest parameter) gets the copy, so a rule never rates lower for it.
    const ownWords = matches.length !== 1;
    return words.some(
      (_, i) =>
        startsCli(words, i) &&
        matches(flightdeckWords(words, i + 1), ownWords ? words.slice(i + 1) : []),
    );
  });
}

/** A runner (`bunx fd persona $V qa`, `sh -c 'fd ...'`) given the CLI and a noun or verb the shell expands. */
export const runnerHidesAVerb = (prog: string, args: string[], fed = false) => {
  if (!RUNNERS.includes(prog)) return false;
  return runnerReadings(args).some((words) => {
    const at = words.findIndex((w, i) => startsCli(words, i) && !program(w).includes("$"));
    // Building or testing the entry file does not run it: what follows `bin.ts` in `bun build bin.ts --outfile $OUT`
    // is no command. Run, its words are the CLI's, so a command the shell expands hides it (#3570).
    const runs = !words.slice(0, Math.max(at, 0)).some((w) => w === "build" || w === "test");
    return at >= 0 && hidesItsVerb(words.slice(at + 1), !runs, fed);
  });
};

/**
 * A CLI line whose name, noun or verb the reader cannot see (#3559): the shell expands it before it runs. Every
 * rule reads the verb from the words, so a line that hides it would pass as an ordinary shell command; it is
 * high instead.
 */
export const HIDDEN_VERB =
  "runs a flightdeckd command whose name, noun or verb the shell expands before it runs (a variable, a glob, a brace list or an ANSI-C quote), so the line does not say what it does";

/**
 * Whether the line runs `<command> <verb>` of the Flightdeck CLI, for one of `verbs`. The verb is read as
 * the word after the command, since a value flag before it (`--language en`) shifts the words.
 */
export function runsCliVerb(
  prog: string,
  args: string[],
  command: string,
  verbs: string[],
): boolean {
  // A runner's text that never names the command is no run of it: skip the walk over its CLI starts (#3566).
  if (!isCliProgram(prog) && !args.some((a) => unquoted(a).split(/\s+/).includes(command)))
    return false;
  return runsFlightdeckWords(
    prog,
    args,
    ([first, verb]) => first === command && verbs.includes(verb ?? ""),
  );
}
