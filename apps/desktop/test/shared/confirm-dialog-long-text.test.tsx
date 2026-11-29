import { afterEach, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";

registerDom();
const { cleanup, render, screen } = await import("@testing-library/react");
const { ConfirmDialog } = await import("../../src/shared/feedback/index.ts");

afterEach(cleanup);

/**
 * Every confirmation names something the person typed or a file supplied (a workflow, a host, a
 * session): one long word with no space runs past the dialog on a 360 px window (#4728).
 * happy-dom has no layout, so the test reads the classes that let the text break and shrink.
 */
const BREAKS = /(?:^|\s)(?:wrap-anywhere|break-all)(?:\s|$)/;
const SHRINKS = /(?:^|\s)min-w-0(?:\s|$)/;
const NAME = `release-and-publish-${"very-long-workflow-name-".repeat(4)}final`;

test("the description of a confirmation breaks and shrinks inside the dialog", () => {
  render(
    <ConfirmDialog
      message={`Trust ${NAME}?`}
      confirmLabel="Trust"
      onConfirm={() => {}}
      onCancel={() => {}}
    />,
  );
  const description = screen.queryByText(`Trust ${NAME}?`);
  const classes = description?.getAttribute("class") ?? "";
  expect({
    shown: description !== null,
    breaks: BREAKS.test(classes),
    shrinks: SHRINKS.test(classes),
  }).toEqual({ shown: true, breaks: true, shrinks: true });
});

test("the warning of a confirmation breaks and shrinks inside the dialog", () => {
  render(
    <ConfirmDialog
      message="Remove the host?"
      warning={`Sessions on ${NAME} leave the list.`}
      confirmLabel="Remove"
      onConfirm={() => {}}
      onCancel={() => {}}
    />,
  );
  const warning = screen.queryByText(`Sessions on ${NAME} leave the list.`);
  const classes = warning?.getAttribute("class") ?? "";
  expect({
    shown: warning !== null,
    breaks: BREAKS.test(classes),
    shrinks: SHRINKS.test(classes),
  }).toEqual({ shown: true, breaks: true, shrinks: true });
});
