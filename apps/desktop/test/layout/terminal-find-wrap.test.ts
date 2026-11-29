import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";

const css = readStyles(join(import.meta.dir, "../../src/styles.css"));
/** The declarations of one `@utility` block; "" when there is none. */
const utility = (name: string) => css.split(`@utility ${name} {`)[1]?.split(/\n}\n/)[0] ?? "";

// Pinned on the stylesheet's text on purpose, as toggle-pressed does: a probe at 360 px found the
// row 522 px wide (582 in pt-BR) in a 336 px box, with Next and Close past the edge (#4790).
describe("terminal-find-wrap: the search bar fits a narrow window (#4790)", () => {
  test("the row wraps onto another line instead of running past the window", () => {
    const row = utility("terminal-find");
    expect({ found: row !== "", wraps: /flex-wrap: wrap;/.test(row) }).toEqual({
      found: true,
      wraps: true,
    });
  });

  test("the search box takes the free width of its line, and keeps room to type before the row wraps", () => {
    const box = utility("terminal-find-box");
    expect({ found: box !== "", basis: /flex: 1 1 8rem;/.test(box) }).toEqual({
      found: true,
      basis: true,
    });
  });
});
