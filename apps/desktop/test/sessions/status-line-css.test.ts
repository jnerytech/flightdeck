import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";

const css = readStyles(join(import.meta.dir, "../../src/styles.css"));

/** The body of one `@utility` block, nested rules included. */
function utility(name: string): string {
  const start = css.indexOf(`@utility ${name} {`);
  if (start < 0) return "";
  let depth = 0;
  for (let at = css.indexOf("{", start); at < css.length; at++) {
    if (css[at] === "{") depth++;
    if (css[at] === "}" && --depth === 0) return css.slice(start, at + 1);
  }
  return "";
}

// Issue #4920: the line under the message box never wrapped and its chips had no maximum width, so a long
// model id was wider than a 360 px window and the row overflowed to the left. The row wraps, and a chip
// stays inside it.
describe("the status line under the message box fits a narrow window (#4920)", () => {
  test("the row wraps onto a second line when it is too narrow", () => {
    expect(utility("session-status")).toMatch(/flex-wrap: wrap/);
  });

  test("a chip never grows past the row, and a model id with no spaces breaks at its edge", () => {
    const chip = utility("mode-chip");
    expect(chip).toMatch(/max-width: 100%/);
    expect(chip).toMatch(/overflow-wrap: anywhere/);
    expect(chip).toMatch(/text-align: left/);
    // A pill radius turns into half the height of a wrapped chip and bites into its text.
    expect(chip).toMatch(/border-radius: 0\.75rem/);
  });
});
