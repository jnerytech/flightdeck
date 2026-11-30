import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";

const css = readStyles(join(import.meta.dir, "../../src/styles.css"));

/** The declarations of the base-layer rule whose selector list holds `selector`, or "". */
function baseRule(selector: string): string {
  const base = css.indexOf("@layer base {", css.indexOf("Pointer targets of WCAG 2.5.8"));
  if (base < 0) return "";
  const at = css.indexOf(selector, base);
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
    const body = baseRule('[data-slot="switch"]');
    expect(body.includes("min-height: 1.5rem"), "min-height").toBe(true);
    expect(body.includes("padding-block: 0.25rem"), "padding-block").toBe(true);
    expect(body.includes("background-clip: content-box"), "background-clip").toBe(true);
  });
});
