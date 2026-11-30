import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import {
  COMPOSITION_ALLOWED,
  compositionProblems,
  unguardedByFile,
  unguardedKeyHandlers,
} from "../../lib/ratchets/composition-keys.ts";

const root = resolve(import.meta.dir, "../../..");
const sites = (source: string) => unguardedKeyHandlers(source).map((found) => found.site);

describe("composition keys: a handler that reads Enter or Escape asks composing() first (#5304)", () => {
  test("an Enter or Escape handler that never asks is found, with its line", () => {
    const source = [
      "const a = (e) => {",
      '  if (e.key === "Enter") go();',
      "};",
      "function b(event) {",
      '  if (event.key !== "Escape") return;',
      "}",
    ].join("\n");
    expect(unguardedKeyHandlers(source)).toEqual([
      { line: 2, site: '.key === "Enter"' },
      { line: 5, site: '.key !== "Escape"' },
    ]);
  });

  test("a switch case and a reversed comparison are found too", () => {
    const source = [
      "const a = (e) => {",
      "  switch (e.key) {",
      '    case "Enter":',
      "      return 1;",
      "  }",
      "};",
      'const b = (e) => "Escape" === e.key;',
    ].join("\n");
    expect(sites(source)).toEqual(['case "Enter":', '"Escape" === e.key']);
  });

  test("a handler that asks composing() before the key is not found", () => {
    const source = [
      "const a = (e) => {",
      "  if (composing(e.nativeEvent)) return;",
      '  if (e.key === "Enter") go();',
      "};",
      'const b = (e) => e.key === "Escape" && !composing(e.nativeEvent) && close();',
      "function c(e): void {",
      '  if (e.key !== "Escape" || composing(e)) return;',
      "}",
    ].join("\n");
    expect(sites(source)).toEqual([]);
  });

  test("a guard that comes after the key's own statement does not cover it", () => {
    const source = [
      "const a = (e) => {",
      '  if (e.key === "Enter") submit();',
      "  if (composing(e.nativeEvent)) return;",
      "};",
    ].join("\n");
    expect(sites(source)).toEqual(['.key === "Enter"']);
  });

  test("a key that returns first, then asks composing() in the next statement, is guarded", () => {
    const source = [
      "const a = (e) => {",
      '  if (e.key !== "Enter" || e.repeat) return;',
      "  if (composing(e.nativeEvent)) return;",
      "  submit();",
      "};",
    ].join("\n");
    expect(sites(source)).toEqual([]);
  });

  test("the code of a key, a template string and a list of keys are found", () => {
    const source = [
      'const a = (e) => e.code === "NumpadEnter" && go();',
      "const b = (e) => e.key === `Escape` && go();",
      'const c = (e) => ["Enter", "Escape"].includes(e.key) && go();',
    ].join("\n");
    expect(unguardedKeyHandlers(source)).toHaveLength(3);
  });

  test("a guard at the top of the braced block the key opens is a guard", () => {
    const source = [
      "const a = (e) => {",
      '  if (e.key === "Enter") {',
      "    if (composing(e.nativeEvent)) return;",
      "    go();",
      "  }",
      "};",
    ].join("\n");
    expect(sites(source)).toEqual([]);
  });

  test("a dialog's onEscapeKeyDown is an Escape handler", () => {
    const source = [
      "const a = <Dialog onEscapeKeyDown={(event) => {",
      "  if (busy) event.preventDefault();",
      "}} />;",
      "const b = <Dialog onEscapeKeyDown={(event) => {",
      "  if (busy || composing(event)) event.preventDefault();",
      "}} />;",
    ].join("\n");
    expect(unguardedKeyHandlers(source)).toEqual([{ line: 1, site: "onEscapeKeyDown" }]);
  });

  test("a braced key block does not borrow the guard of the statement after it", () => {
    const source = [
      "const a = (e) => {",
      '  if (e.key === "Enter") { go() }',
      "  if (composing(e)) return;",
      "};",
    ].join("\n");
    expect(sites(source)).toEqual(['.key === "Enter"']);
  });

  test("an onEscapeKeyDown is judged by its own handler, not its component or its sibling props", () => {
    const source = [
      "function C() {",
      '  const h = (e) => { if (composing(e)) return; if (e.key === "Enter") x(); };',
      "  return (",
      "    <>",
      "      <D onEscapeKeyDown={(e) => { a(); }} onInteractOutside={(e) => { if (composing(e)) e.preventDefault(); }} />",
      "      <D onEscapeKeyDown={(e) => { b(); }} />",
      "      <D onEscapeKeyDown={(e) => { if (composing(e)) e.preventDefault(); }} />",
      "    </>",
      "  );",
      "}",
    ].join("\n");
    expect(unguardedKeyHandlers(source).map((found) => found.line)).toEqual([5, 6]);
  });

  test("a guard in another function does not cover this one", () => {
    const source = [
      "const a = (e) => {",
      "  if (composing(e.nativeEvent)) return;",
      "};",
      "const b = (e) => {",
      '  if (e.key === "Enter") go();',
      "};",
    ].join("\n");
    expect(sites(source)).toEqual(['.key === "Enter"']);
  });

  test("a key named in a comment, a string or another key is not a handler", () => {
    const source = [
      '// if (e.key === "Enter") go();',
      '/* e.key === "Escape" */',
      'const a = (e) => e.key === "Tab";',
      'const label = "Enter";',
    ].join("\n");
    expect(sites(source)).toEqual([]);
  });
});

describe("composition keys: the allowlist", () => {
  const found = { "a.tsx": [{ line: 3, site: '.key === "Enter"' }] };

  test("a handler in a file nobody listed is a problem naming file and line", () => {
    expect(compositionProblems(found, {})).toEqual([
      'a.tsx:3 reads .key === "Enter" without asking composing(): guard it, or list the file with a reason',
    ]);
  });

  test("a listed file with the same count and a reason is fine", () => {
    expect(compositionProblems(found, { "a.tsx": { count: 1, reason: "a button" } })).toEqual([]);
  });

  test("a count that no longer matches, a stale entry and an empty reason are problems", () => {
    expect(
      compositionProblems(found, {
        "a.tsx": { count: 2, reason: "two buttons" },
        "gone.tsx": { count: 1, reason: "was a button" },
        "b.tsx": { count: 1, reason: "  " },
      }),
    ).toEqual([
      "a.tsx: allowed 2 unguarded handler(s), found 1",
      "gone.tsx: allowed, but no unguarded handler is left: remove the entry",
      "b.tsx: allowed, but no unguarded handler is left: remove the entry",
      "b.tsx: the allowlist entry has no reason",
    ]);
  });
});

describe("composition keys: the app", () => {
  test("every Enter or Escape handler in the app asks composing(), or its file is listed with a reason", () => {
    expect(compositionProblems(unguardedByFile(root), COMPOSITION_ALLOWED)).toEqual([]);
  });

  test("the scan reads the app: the allowlisted files are found", () => {
    expect(Object.keys(unguardedByFile(root)).length).toBeGreaterThan(5);
  });
});
