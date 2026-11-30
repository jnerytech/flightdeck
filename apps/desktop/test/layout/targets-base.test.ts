import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";

const css = readStyles(join(import.meta.dir, "../../src/styles.css"));

/** The declarations of the rule in the targets file that holds `selector`, or "". */
function baseRule(selector: string): string {
  const start = css.indexOf("The floor for every checkbox, radio and switch");
  if (start < 0) return "";
  const at = css.indexOf(selector, start);
  if (at < 0) return "";
  return css.slice(css.indexOf("{", at), css.indexOf("}", at));
}

// Issues #5411 to #5414: a checkbox, a radio and a switch kept the browser's 13 px or the shared
// 18 px track, screen after screen. One base rule gives the floor; a screen no longer adds a class.
describe("targets-base: a checkbox, a radio and a switch are targets of at least 24 px by default", () => {
  test("a checkbox and a radio have a 24 px floor each way", () => {
    for (const selector of ['input[type="checkbox"]', 'input[type="radio"]']) {
      const body = baseRule(selector);
      expect(body.includes("min-width: 1.5rem"), `${selector} min-width`).toBe(true);
      expect(body.includes("min-height: 1.5rem"), `${selector} min-height`).toBe(true);
    }
  });

  test("a switch is a 24 px box whose padding is not painted, so its track keeps its look", () => {
    const body = baseRule('[data-slot="switch"] {');
    expect(body.includes("min-height: 1.5rem"), "min-height").toBe(true);
    expect(body.includes("background-clip: content-box"), "background-clip").toBe(true);
    expect(body.includes("border-block-width: 0"), "border-block-width").toBe(true);
  });

  test("the padding is what each size's track leaves of 24 px: the default and the small switch", () => {
    expect(baseRule('[data-slot="switch"][data-size="default"] {')).toContain(
      "padding-block: 0.175rem",
    );
    expect(baseRule('[data-slot="switch"][data-size="sm"] {')).toContain(
      "padding-block: 0.3125rem",
    );
  });
});
