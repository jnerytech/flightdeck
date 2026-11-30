import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/** A key handler of the app that acts on Enter or Escape and never asks the composition helper. */
export type UnguardedKeyHandler = Readonly<{ line: number; site: string }>;

const KEYS = "Enter|NumpadEnter|Escape|Esc";
const QUOTED = `["'\`](?:${KEYS})["'\`]`;
const KEY_SITE = new RegExp(
  [
    String.raw`(?:\.key|\.code|\bkey)\s*[!=]==?\s*${QUOTED}`,
    String.raw`${QUOTED}\s*[!=]==?\s*\w+(?:\.\w+)*\.(?:key|code)\b`,
    String.raw`\bcase\s+${QUOTED}\s*:`,
    String.raw`\[[^\]]*["'](?:${KEYS})["'][^\]]*\]\.includes\(`,
    String.raw`\bonEscapeKeyDown\b`,
  ].join("|"),
  "g",
);

const OPEN = new Set(["(", "[", "{"]);
const CLOSE = new Set([")", "]", "}"]);

/** The source with its comments blanked, keeping every offset and line number. */
function blankComments(source: string): string {
  return source
    .replaceAll(/(^|\s)\/\*[\s\S]*?\*\//g, (comment) => comment.replaceAll(/[^\n]/g, " "))
    .replaceAll(/(^|\s)\/\/.*$/gm, (comment) => comment.replaceAll(/[^\n]/g, " "));
}

/** Whether the `{` at `open` starts a function body (not an `if`, `for`, `switch`, `catch` or object). */
function opensFunctionBody(code: string, open: number): boolean {
  const raw = code.slice(0, open).trimEnd();
  if (raw.endsWith("=>")) return true;
  // A return type sits between the parameters and the body: `(a: number): void {`.
  const head = raw.replace(/\)\s*:\s*[\w<>[\]|&. ,]+$/, ")");
  if (!head.endsWith(")")) return false;
  let depth = 0;
  for (let i = head.length - 1; i >= 0; i--) {
    const char = head[i] as string;
    if (CLOSE.has(char)) depth++;
    else if (OPEN.has(char) && --depth === 0) {
      const before = head.slice(0, i).trimEnd();
      return !/\b(?:if|for|while|switch|catch|with)$/.test(before);
    }
  }
  return false;
}

/** The text of the innermost function around `site`: its block body, or its expression body. */
function enclosingFunction(code: string, site: number): { start: number; end: number } | null {
  let depth = 0;
  let crossedStatement = false;
  for (let i = site - 1; i >= 0; i--) {
    const char = code[i] as string;
    if (CLOSE.has(char)) depth++;
    else if (OPEN.has(char)) {
      if (depth > 0) depth--;
      else if (char === "{" && opensFunctionBody(code, i))
        return { start: i, end: matching(code, i) };
      else crossedStatement = false;
    } else if (depth === 0) {
      if (char === ";") crossedStatement = true;
      else if (char === ">" && code[i - 1] === "=" && !crossedStatement) {
        return { start: i, end: expressionEnd(code, site) };
      }
    }
  }
  return null;
}

/** The offset of the closer that matches the opener at `open`. */
function matching(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const char = code[i] as string;
    if (OPEN.has(char)) depth++;
    else if (CLOSE.has(char) && --depth === 0) return i;
  }
  return code.length;
}

/** Where an expression-bodied arrow that holds `site` ends: the first unmatched closer, comma or `;`. */
function expressionEnd(code: string, site: number): number {
  let depth = 0;
  for (let i = site; i < code.length; i++) {
    const char = code[i] as string;
    if (OPEN.has(char)) depth++;
    else if (CLOSE.has(char)) {
      if (depth === 0) return i;
      depth--;
    } else if (depth === 0 && (char === "," || char === ";")) return i;
  }
  return code.length;
}

/**
 * Whether a guard covers the key read at `site`: `composing(` comes before it in the function, or in the same
 * statement after it (`key === "Esc" && !composing(e)`), or the statement is an early `return` and the next
 * statement asks.
 */
function asksComposing(code: string, start: number, site: number): boolean {
  if (code.slice(start, site).includes("composing(")) return true;
  const end = expressionEnd(code, site);
  if (code.slice(site, end).includes("composing(")) return true;
  const block = /^\)\s*\{/.exec(code.slice(end));
  if (block !== null) {
    const open = end + block[0].length;
    const first = /^[^;]*;/.exec(code.slice(open, matching(code, open - 1)));
    if (first?.[0].includes("composing(")) return true;
  }
  const early = /^\)?\s*return\b[^;]*;/.exec(code.slice(end));
  if (early === null) return false;
  const next = /^[^;]*;/.exec(code.slice(end + early[0].length));
  return next?.[0].includes("composing(") ?? false;
}

/**
 * Every place where a function reads the Enter or Escape key and does not ask `composing(` first (#5304): the key that commits an accent or an IME word is not for the
 * field's handler. Comments are blanked first, keeping the line numbers.
 */
export function unguardedKeyHandlers(source: string): UnguardedKeyHandler[] {
  const code = blankComments(source);
  const found: UnguardedKeyHandler[] = [];
  const seen = new Set<number>();
  for (const match of code.matchAll(KEY_SITE)) {
    const at = match.index ?? 0;
    const prop = /^onEscapeKeyDown\s*=\s*\{/.exec(code.slice(at));
    if (prop !== null) {
      // A dialog's own prop: only its handler counts, not the component around it or the props beside it.
      const open = at + prop[0].length - 1;
      if (code.slice(open, matching(code, open)).includes("composing(")) continue;
      found.push({ line: code.slice(0, at).split("\n").length, site: match[0].trim() });
      continue;
    }
    const range = enclosingFunction(code, at) ?? { start: at, end: at };
    if (asksComposing(code, range.start, at)) continue;
    if (seen.has(range.start)) continue;
    seen.add(range.start);
    found.push({ line: code.slice(0, at).split("\n").length, site: match[0].trim() });
  }
  return found;
}

/** The files of the app's source that a key handler can live in (the vendored `components/ui` is out). */
function appSources(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && !path.endsWith(join("src", "components", "ui"))) {
          walk(path);
        }
      } else if (/\.tsx?$/.test(entry.name)) files.push(path);
    }
  };
  walk(join(root, "apps/desktop/src"));
  return files;
}

/** The unguarded Enter and Escape handlers per file of the app, files with none left out. */
export function unguardedByFile(root: string): Record<string, UnguardedKeyHandler[]> {
  const result: Record<string, UnguardedKeyHandler[]> = {};
  for (const file of appSources(root)) {
    const found = unguardedKeyHandlers(readFileSync(file, "utf8"));
    if (found.length > 0) result[relative(root, file).replaceAll("\\", "/")] = found;
  }
  return result;
}

/** What an allowed file is allowed: how many unguarded handlers it holds, and why none needs the helper. */
type CompositionAllowance = Readonly<{ count: number; reason: string }>;

/**
 * The files whose Enter or Escape handlers are allowed to skip `composing(`, each with how many and why
 * (#5304). A new handler is guarded, not listed; an entry whose count no longer matches fails the scan.
 */
export const COMPOSITION_ALLOWED: Readonly<Record<string, CompositionAllowance>> = {
  "apps/desktop/src/features/assistant/assist-field.tsx": {
    count: 1,
    reason: "It only marks Esc as handled (preventDefault); it acts on nothing.",
  },
  "apps/desktop/src/features/assistant/model-picker.tsx": {
    count: 1,
    reason: "The key lands on an option row (a div), which holds no text and takes no composition.",
  },
  "apps/desktop/src/features/board/domain/board-keys.ts": {
    count: 1,
    reason: "A pure mapper: its only caller, cardKey, returns before asking it on a composition.",
  },
  "apps/desktop/src/features/home/question-card.tsx": {
    count: 1,
    reason: "The card holds buttons only, no text field, so no composition can start inside it.",
  },
  "apps/desktop/src/features/hosts/folder-picker.tsx": {
    count: 1,
    reason:
      "Enter acts only on a focused folder button; with a text field focused it does nothing.",
  },
  "apps/desktop/src/features/needs-you/page.tsx": {
    count: 1,
    reason: "The listener returns for any text field (`typing`) before it reads the key.",
  },
  "apps/desktop/src/features/permissions/always-allow.tsx": {
    count: 1,
    reason: "It only cancels a repeated Enter (preventDefault); it acts on nothing.",
  },
  "apps/desktop/src/features/permissions/approval-card.tsx": {
    count: 1,
    reason:
      "It acts only when the card itself has the focus (`target === currentTarget`), never a field.",
  },
  "apps/desktop/src/features/permissions/hold-button.tsx": {
    count: 1,
    reason: "A button holds no text: Space and Enter on it are never a composition.",
  },
  "apps/desktop/src/features/sessions/domain/composer-queue.ts": {
    count: 1,
    reason: "Its only caller, the message box, skips a composition before calling it.",
  },
  "apps/desktop/src/features/sessions/use-hub-cursor.ts": {
    count: 1,
    reason: "The listener returns for any text field (`typing`) before it reads the key.",
  },
  "apps/desktop/src/features/tabs/tab-overflow.tsx": {
    count: 1,
    reason: "The key lands on an option row (a div), which holds no text and takes no composition.",
  },
  "apps/desktop/src/features/tabs/tab-switcher.tsx": {
    count: 1,
    reason: "The switcher is a holding-Ctrl overlay with no text field; Esc only closes it.",
  },
  "apps/desktop/src/features/terminal/domain/terminal-view.ts": {
    count: 1,
    reason:
      "A pure mapper: its only caller, the xterm key handler, returns on a composition first.",
  },
};

/** What is wrong with the scan: a handler nobody listed, or an allowlist entry that is stale or has no reason. */
export function compositionProblems(
  found: Readonly<Record<string, readonly UnguardedKeyHandler[]>>,
  allowed: Readonly<Record<string, CompositionAllowance>>,
): string[] {
  const problems: string[] = [];
  for (const [file, handlers] of Object.entries(found)) {
    const allowance = allowed[file];
    if (allowance === undefined) {
      for (const handler of handlers) {
        problems.push(
          `${file}:${handler.line} reads ${handler.site} without asking composing(): guard it, or list the file with a reason`,
        );
      }
    } else if (allowance.count !== handlers.length) {
      problems.push(
        `${file}: allowed ${allowance.count} unguarded handler(s), found ${handlers.length}`,
      );
    }
  }
  for (const [file, allowance] of Object.entries(allowed)) {
    if (found[file] === undefined)
      problems.push(`${file}: allowed, but no unguarded handler is left: remove the entry`);
    if (allowance.reason.trim() === "") problems.push(`${file}: the allowlist entry has no reason`);
  }
  return problems;
}
