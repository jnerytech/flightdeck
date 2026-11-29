import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render } = await import("@testing-library/react");
const { ConfirmDialog } = await import("../../src/shared/feedback/index.ts");

afterEach(cleanup);

/**
 * A name with no space in it (a webhook, a snippet) has nowhere to break: in a 360 px window the
 * dialog's message would run past its box. The dialog's content is a grid, so the message and the
 * header around it need `min-w-0` for their column to shrink. happy-dom has no layout, so the
 * test reads the classes.
 */
const LONG_NAME = "team-channel-alerts-".repeat(5);
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b/;
const classOf = (el: Element | null) => el?.getAttribute("class") ?? "";

describe("ConfirmDialog: a long unbroken name in the message (#4700)", () => {
  test("the message breaks and its header lets the column shrink", () => {
    render(
      <ConfirmDialog
        message={`Remove ${LONG_NAME}?`}
        confirmLabel="Remove"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    const message = document.querySelector('[data-slot="alert-dialog-description"]');
    const header = message?.parentElement ?? null;
    expect({
      messageShown: message?.textContent?.includes(LONG_NAME) === true,
      messageBreaks: BREAKS.test(classOf(message)),
      messageShrinks: classOf(message).split(/\s+/).includes("min-w-0"),
      headerShrinks: classOf(header).split(/\s+/).includes("min-w-0"),
    }).toEqual({
      messageShown: true,
      messageBreaks: true,
      messageShrinks: true,
      headerShrinks: true,
    });
  });
});
