import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";
import { registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render, screen } = await import("@testing-library/react");
const { ConfirmDialog } = await import("../../src/shared/feedback/index.ts");

afterEach(cleanup);

const css = readStyles(join(import.meta.dir, "../../src/styles.css"));

/** The declarations of the first rule whose selector list holds `selector`, or "" when none does. */
function ruleFor(selector: string): string {
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (match[1]?.includes(selector)) return match[2] ?? "";
  }
  return "";
}

const NAME = `release-and-publish-${"very-long-host-name-".repeat(4)}final`;

// Issue #4739: a title or a confirming button can carry a host, a vault entry or a card name. A word
// with no space in it ran past the dialog at 360 px. happy-dom has no layout, so the tests read the
// stylesheet and the mark the wrapping rule keys on.
describe("dialog-title-wrap: a long unbroken name in a dialog title or its confirming button stays inside", () => {
  test.each(["dialog-title", "alert-dialog-title"])("the %s slot breaks and shrinks", (slot) => {
    const rule = ruleFor(`[data-slot="${slot}"]`);
    expect({
      breaks: /overflow-wrap:\s*anywhere/.test(rule),
      shrinks: /min-width:\s*0/.test(rule),
    }).toEqual({ breaks: true, shrinks: true });
  });

  test("the confirming button of a confirmation wraps its label and keeps its height", () => {
    render(
      <ConfirmDialog
        message="Use this host?"
        confirmLabel={`Use ${NAME}`}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    const button = screen.getByRole("button", { name: `Use ${NAME}` });
    const rule = ruleFor(`[data-slot="${button.getAttribute("data-slot")}"]`);
    expect({
      wraps: /white-space:\s*normal/.test(rule),
      breaks: /overflow-wrap:\s*anywhere/.test(rule),
      shrinks: /min-width:\s*0/.test(rule) && /flex-shrink:\s*1/.test(rule),
      grows: /height:\s*auto/.test(rule) && /min-height:\s*2\.25rem/.test(rule),
    }).toEqual({ wraps: true, breaks: true, shrinks: true, grows: true });
  });
});
