import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";
import { translator } from "../../src/i18n/index.ts";
import { registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render, screen } = await import("@testing-library/react");
const { TContext } = await import("../../src/i18n/context.tsx");
const { Dialog, DialogTitle } = await import("../../src/components/ui/dialog.tsx");
const { AppDialogContent } = await import("../../src/shared/feedback/index.ts");

afterEach(cleanup);

const css = readStyles(join(import.meta.dir, "../../src/styles.css"));

/** The declarations of the first rule whose selector list holds `selector`, or "" when none does. */
function ruleFor(selector: string): string {
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (match[1]?.includes(selector)) return match[2] ?? "";
  }
  return "";
}

// Issue #4856: a confirmation taller than the window kept the vendored transform centering and no
// height limit, so its top and its buttons fell out of the window. It gets the dialog's own rule.
describe("dialog-reach: a confirmation never outgrows the window", () => {
  test("the alert dialog is centered by its margins and scrolls inside the window", () => {
    const rule = ruleFor('[data-slot="alert-dialog-content"]');
    expect({
      centered:
        /inset:\s*0/.test(rule) && /margin:\s*auto/.test(rule) && /translate:\s*none/.test(rule),
      limited: /max-height:\s*calc\(100%\s*-\s*2rem\)/.test(rule),
      scrolls: /overflow-y:\s*auto/.test(rule),
    }).toEqual({ centered: true, limited: true, scrolls: true });
  });
});

// Issue #4857: the × sits over the dialog's top right corner; a title that fills its line ran under it.
describe("dialog-reach: a long title keeps clear of the ×", () => {
  test("the × is a direct child of the content and a rule gives the title room on its end side", () => {
    render(
      <TContext.Provider value={translator("en")}>
        <Dialog open>
          <AppDialogContent aria-describedby={undefined}>
            <DialogTitle>{"a-very-long-host-name-".repeat(6)}</DialogTitle>
          </AppDialogContent>
        </Dialog>
      </TContext.Provider>,
    );
    const close = screen.getByRole("button", { name: "Close" });
    let rule = "";
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = match[1] ?? "";
      if (selector.includes("dialog-close") && selector.includes("dialog-title"))
        rule = match[2] ?? "";
    }
    expect({
      closeInContent: close.parentElement?.getAttribute("data-slot") === "dialog-content",
      closeSlot: close.getAttribute("data-slot"),
      room: /padding-inline-end:\s*1\.5rem/.test(rule),
    }).toEqual({ closeInContent: true, closeSlot: "dialog-close", room: true });
  });
});
