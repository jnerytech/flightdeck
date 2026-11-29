import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";

const css = readStyles(join(import.meta.dir, "../../src/styles.css"));

/** The declarations of the rule whose selector list holds `slot`, or "" when no rule names it. */
function ruleFor(slot: string): string {
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (match[1]?.includes(`[data-slot="${slot}"]`)) return match[2] ?? "";
  }
  return "";
}

// Issue #4729: a dialog description names a vault entry, a host, a card or an ssh prompt. A word
// with no space in it ran past the dialog at 360 px. The vendored components keep the CLI's
// classes, so one rule outside them covers every caller.
describe("dialog-description-wrap: a long unbroken word in a description breaks inside the dialog", () => {
  test.each(["dialog-description", "alert-dialog-description"])(
    "the %s slot breaks and shrinks",
    (slot) => {
      const rule = ruleFor(slot);
      expect({
        breaks: /overflow-wrap:\s*anywhere/.test(rule),
        shrinks: /min-width:\s*0/.test(rule),
      }).toEqual({ breaks: true, shrinks: true });
    },
  );
});
