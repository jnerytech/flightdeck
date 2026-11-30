/**
 * Issue #5291: the shell's own reading of a command line: where a quote opens and closes, the words and
 * segments it cuts, and the words it expands before a command sees them. Pure: `invocation.ts` and `shell-call.ts` read
 * what a line runs from the words made here.
 */

/** Quotes and backslashes cut out, as the shell does: `fd "appr"ove` is `fd approve`. */
export const unquoted = (word: string) => word.replace(/["'\\]/g, "").toLowerCase();

/** Inside single quotes everything is literal up to the close; an ANSI-C quote lets a backslash escape anything. */
function stepInSingles(open: string, c: string, i: number): { open: string; next: number } {
  if (open === "$'" && c === "\\") return { open, next: i + 2 };
  return { open: c === "'" ? "" : open, next: i + 1 };
}

/**
 * One step of the shell's reading of quotes (#3559): the quote in force after the character at `i` (`"`, `'`, `$'`
 * for an ANSI-C quote, or "" outside one) and where the next step starts. A backslash escapes the next character
 * outside quotes, and inside double quotes only `"`, `\`, `$` and the backtick; single quotes take everything up
 * to their close; an ANSI-C quote lets a backslash escape anything, its own closing quote included.
 */
export function stepQuote(open: string, text: string, i: number): { open: string; next: number } {
  const c = text.charAt(i);
  if (open === "'" || open === "$'") return stepInSingles(open, c, i);
  if (c === "\\" && (open === "" || '"\\$`'.includes(text.charAt(i + 1))))
    return { open, next: i + 2 };
  if (open === '"') return { open: c === '"' ? "" : open, next: i + 1 };
  if (c === "$" && text.charAt(i + 1) === "'") return { open: "$'", next: i + 2 };
  return { open: c === '"' || c === "'" ? c : "", next: i + 1 };
}

/** The `&` of `2>&1`, `>&2`, `<&3` and `&>file` is a redirection's, not the end of a command (#3570). */
const inRedirection = (separator: string, text: string, i: number) =>
  separator === "&" && (/[<>]/.test(text.charAt(i - 1)) || text.charAt(i + 1) === ">");

/**
 * The words of `text` as the shell cuts them (#3570): a blank ends a word only outside quotes, and a backslash
 * escapes the blank after it, so `a\ b\  c` is two words. Each word keeps its quotes and backslashes.
 */
export function shellWords(text: string): string[] {
  const words: string[] = [];
  let quote = "";
  let from = -1;
  for (let i = 0; i < text.length; ) {
    const step = stepQuote(quote, text, i);
    if (quote === "" && step.open === "" && step.next === i + 1 && /\s/.test(text.charAt(i))) {
      if (from >= 0) words.push(text.slice(from, i));
      from = -1;
    } else if (from < 0) from = i;
    quote = step.open;
    i = step.next;
  }
  if (from >= 0) words.push(text.slice(from));
  return words;
}

/** `text` cut at each of `separators` (the longest first) that sits outside single and double quotes. */
export function splitOutsideQuotes(text: string, separators: string[]): string[] {
  const parts: string[] = [];
  let quote = "";
  let from = 0;
  for (let i = 0; i < text.length; ) {
    const step = stepQuote(quote, text, i);
    const separator =
      quote === "" && step.open === ""
        ? separators.find((s) => text.startsWith(s, i) && !inRedirection(s, text, i))
        : undefined;
    if (separator === undefined) {
      quote = step.open;
      i = step.next;
      continue;
    }
    parts.push(text.slice(from, i));
    i += separator.length;
    from = i;
  }
  parts.push(text.slice(from));
  return parts;
}

/** Ends a word the shell expands (`$V`, `r*`, `{a,b}`): kept by `readArguments`, tested by `hidesItsVerb`. */
export const EXPANDS = "\u0000";

/** Whether the shell expands the word (a variable, a glob, a brace list, an ANSI-C quote) before the command reads it. */
export const isExpanded = (word: string | undefined): boolean => (word ?? "").includes(EXPANDS);

/**
 * Whether the shell expands something in a word as written (#3559): a variable, a command, a glob, a brace list or
 * range, or an ANSI-C quote. Single quotes and an escaped character are literal, and double quotes expand only a
 * variable or a command, so `'a,b'`, `"*.ts"` and `rem\*ove` are plain words.
 */
function expandsInPlace(raw: string): boolean {
  let open = "";
  for (let i = 0; i < raw.length; ) {
    const c = raw.charAt(i);
    const step = stepQuote(open, raw, i);
    if (c !== "\\") {
      if (
        open === "" &&
        ("$`*?[{,".includes(c) || (c === "." && /\w\.\.\w/.test(raw.slice(i - 1, i + 3))))
      )
        return true;
      if (open === '"' && "$`".includes(c)) return true;
    }
    open = step.open;
    i = step.next;
  }
  return false;
}

/**
 * The arguments as the shell hands them over: words inside an open quote are one argument (`--config "/x y/c.json"`),
 * unquoted, and a word the shell expands ends in `EXPANDS`. A word that ends in a `\` escapes the blank after it, and the split on blanks lost how many there were:
 * one makes the next word part of this one, two or more end it. `escapedBlank` picks the reading.
 */
function readArguments(args: string[], escapedBlank: boolean): string[] {
  const words: string[] = [];
  let open = "";
  let current = "";
  let escaped = false;
  for (const arg of args) {
    current = open || escaped ? `${current} ${arg}` : arg;
    escaped = false;
    for (let i = 0; i < arg.length; ) {
      const step = stepQuote(open, arg, i);
      open = step.open;
      escaped = escapedBlank && step.next > arg.length && open === "";
      i = step.next;
    }
    if (!open && !escaped) {
      words.push(unquoted(current) + (expandsInPlace(current) ? EXPANDS : ""));
      current = "";
    }
  }
  if (open || escaped) words.push(unquoted(current) + (expandsInPlace(current) ? EXPANDS : ""));
  return words;
}

/** Every way the shell may have read the arguments: one, or two when a word ends in a `\` outside a quote. */
export function shellReadings(args: string[]): string[][] {
  const joined = readArguments(args, true);
  const separate = readArguments(args, false);
  return joined.length === separate.length ? [joined] : [joined, separate];
}
