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

  test("a switch is a 24 px box whose transparent border is not painted, so its track keeps its look", () => {
    const body = baseRule('[data-slot="switch"] {');
    expect(body.includes("min-height: 1.5rem"), "min-height").toBe(true);
    expect(body.includes("background-clip: padding-box"), "background-clip").toBe(true);
    expect(body.includes("border-inline-width: 0"), "border-inline-width").toBe(true);
    expect(body.includes("padding-inline: 1px"), "padding-inline").toBe(true);
  });

  test("the border is what each size's track leaves of 24 px, in whole px (a border is snapped to the pixel)", () => {
    expect(baseRule('[data-slot="switch"][data-size="default"] {')).toContain(
      "border-block-width: 0.1875rem",
    );
    expect(baseRule('[data-slot="switch"][data-size="sm"] {')).toContain(
      "border-block-width: 0.3125rem",
    );
  });

  test("the block border never paints: a focused switch keeps its ring, not a 3 px band (border-ring would colour it)", () => {
    expect(baseRule('[data-slot="switch"] {')).toContain("border-color: transparent");
  });

  test("the resting shadow goes, the keyboard focus ring stays: the rule leaves a focused switch its box-shadow", () => {
    expect(baseRule('[data-slot="switch"]:not(:focus-visible) {')).toContain("box-shadow: none");
    expect(baseRule('[data-slot="switch"] {').includes("box-shadow")).toBe(false);
  });
});
