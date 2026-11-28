import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";

registerDom();
const { cleanup, render } = await import("@testing-library/react");
const { InlineNotice } = await import("../../src/shared/feedback/index.ts");

afterEach(cleanup);

describe("aviso-inline: the notice is announced by its tone", () => {
  test("an error is an alert", () => {
    const view = render(<InlineNotice tone="error">it failed</InlineNotice>);
    expect(view.getByRole("alert").textContent).toBe("it failed");
  });

  for (const tone of ["info", "warn", undefined] as const) {
    test(`a ${tone ?? "default"} notice is a polite status, not an alert`, () => {
      const view = render(<InlineNotice tone={tone}>heads up</InlineNotice>);
      expect(view.getByRole("status").textContent).toBe("heads up");
      expect(view.queryByRole("alert")).toBeNull();
    });
  }

  test("it keeps its id, so a control can point at it", () => {
    const view = render(
      <InlineNotice id="n1" tone="error">
        it failed
      </InlineNotice>,
    );
    expect(view.getByRole("alert").id).toBe("n1");
  });

  // happy-dom has no layout: the rule is read from the classes, as the other wrap tests do (#4548).
  test("a word longer than the line wraps inside the notice (#4618)", () => {
    const view = render(<InlineNotice>Worker added to {"x".repeat(200)}</InlineNotice>);
    expect(
      view.getByRole("status").className.split(/\s+/).includes("wrap-anywhere"),
      "the notice has no rule to break a long word, so it runs past its box",
    ).toBe(true);
  });
});
