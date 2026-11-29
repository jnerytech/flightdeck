import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { useState } from "react";
import { registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { useRetryFocus } = await import("../../src/shared/hooks/use-retry-focus.ts");

afterEach(cleanup);

/** A panel whose buttons are `first` and `second`; "Retry" is outside it, like the pressed Try again. */
function Panel(props: Readonly<{ firstDisabled: boolean; secondDisabled?: boolean }>) {
  const retryFocus = useRetryFocus();
  return (
    <div>
      <button type="button" onClick={() => void retryFocus.retry(async () => {})}>
        Retry
      </button>
      <div ref={retryFocus.holder} tabIndex={-1} data-testid="panel">
        <button type="button" disabled={props.firstDisabled}>
          First
        </button>
        <button type="button" disabled={props.secondDisabled === true}>
          Second
        </button>
      </div>
    </div>
  );
}

const retry = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  });
};

/** #4778: a disabled button ignores focus(), so the hook must pick a control that can take it. */
describe("useRetryFocus: where the focus goes after a retry", () => {
  test("a disabled first button is skipped: the next enabled one takes the focus", async () => {
    render(<Panel firstDisabled />);
    await retry();
    expect(document.activeElement === screen.getByRole("button", { name: "Second" })).toBe(true);
  });

  test("an enabled first button takes the focus", async () => {
    render(<Panel firstDisabled={false} />);
    await retry();
    expect(document.activeElement === screen.getByRole("button", { name: "First" })).toBe(true);
  });

  test("with every button disabled, the panel itself takes the focus", async () => {
    render(<Panel firstDisabled secondDisabled />);
    await retry();
    expect(document.activeElement === screen.getByTestId("panel")).toBe(true);
  });
});

/** A panel whose first control sits above an error that is still there after the read. */
function FailingPanel() {
  const retryFocus = useRetryFocus();
  return (
    <div>
      <button type="button" onClick={() => void retryFocus.retry(async () => {})}>
        Retry
      </button>
      <div ref={retryFocus.holder} tabIndex={-1}>
        <button type="button">Export</button>
        <div role="alert">
          <button type="button">Try again</button>
        </div>
      </div>
    </div>
  );
}

/** #4810: a read that fails again keeps its Try again, which must not lose the focus to a control above it. */
describe("useRetryFocus: an error still on screen", () => {
  test("the error's button takes the focus before a control that comes earlier in the panel", async () => {
    render(<FailingPanel />);
    await retry();
    expect(document.activeElement === screen.getByRole("button", { name: "Try again" })).toBe(true);
  });
});

/** A panel whose Retry runs a read that `throws` or returns; the caller catches the rejection. */
function ThrowingPanel(props: Readonly<{ throws: boolean }>) {
  const retryFocus = useRetryFocus();
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          retryFocus
            .retry(async () => {
              if (props.throws) throw new Error("host is down");
            })
            .catch(() => {})
        }
      >
        Retry
      </button>
      <div ref={retryFocus.holder} tabIndex={-1}>
        <button type="button">First</button>
      </div>
    </div>
  );
}

/** A Retry whose read always throws; `outcome` gets how the promise `retry` returned ended. */
function OutcomeProbe(props: Readonly<{ outcome: string[] }>) {
  const retryFocus = useRetryFocus();
  return (
    <button
      type="button"
      onClick={() =>
        retryFocus
          .retry(async () => {
            throw new Error("host is down");
          })
          .then(
            () => props.outcome.push("resolved"),
            () => props.outcome.push("rejected"),
          )
      }
    >
      Retry
    </button>
  );
}

/** #4827: a read that throws still ends the retry, so the pressed button's focus is not lost. */
describe("useRetryFocus: a read that throws", () => {
  test.each([false, true])(
    "with throws=%p the focus goes to the panel's first button",
    async (throws) => {
      render(<ThrowingPanel throws={throws} />);
      await retry();
      expect(document.activeElement === screen.getByRole("button", { name: "First" })).toBe(true);
    },
  );
});

/** #4843: no call site handles the rejection (they write `void retry(...)`), so the hook reports it itself. */
describe("useRetryFocus: a read that throws is reported once, not rethrown", () => {
  test("retry resolves and the error goes to the console, which the app log forwards", async () => {
    const reported = spyOn(console, "error").mockImplementation(() => {});
    const outcome: string[] = [];
    render(<OutcomeProbe outcome={outcome} />);
    await retry();
    const lines = reported.mock.calls
      .map((call) => call.map(String).join(" "))
      .filter((line) => line.includes("host is down"));
    reported.mockRestore();
    expect({ outcome, reported: lines.length }).toEqual({ outcome: ["resolved"], reported: 1 });
  });
});

/** A Retry whose read ends while the person has moved to a field outside the panel. */
function TypingPanel() {
  const retryFocus = useRetryFocus();
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          void retryFocus.retry(async () => {
            (document.querySelector("input") as HTMLInputElement).focus();
          })
        }
      >
        Retry
      </button>
      <input aria-label="Folder" />
      <div ref={retryFocus.holder} tabIndex={-1}>
        <button type="button">First</button>
      </div>
    </div>
  );
}

describe("useRetryFocus: the person moved on before the read ended", () => {
  test("a field the person is typing in outside the panel keeps the focus", async () => {
    render(<TypingPanel />);
    await retry();
    expect(document.activeElement === screen.getByLabelText("Folder")).toBe(true);
  });
});

describe("useRetryFocus: the pressed button stays mounted outside the panel", () => {
  test("a focus that is still on the pressed button goes to the panel's first button", async () => {
    render(<Panel firstDisabled={false} />);
    const pressed = screen.getByRole("button", { name: "Retry" });
    pressed.focus();
    await retry();
    expect(document.activeElement === screen.getByRole("button", { name: "First" })).toBe(true);
  });
});

/** A Retry whose pressed button leaves with the read, so the focus falls on the container around the panel. */
function ContainerPanel() {
  const retryFocus = useRetryFocus();
  const [shown, setShown] = useState(true);
  return (
    <div tabIndex={-1} data-testid="outer">
      {shown && (
        <button
          type="button"
          onClick={() =>
            void retryFocus.retry(async () => {
              (document.querySelector("[data-testid=outer]") as HTMLElement).focus();
              setShown(false);
            })
          }
        >
          Retry
        </button>
      )}
      <div ref={retryFocus.holder} tabIndex={-1}>
        <button type="button">First</button>
      </div>
    </div>
  );
}

describe("useRetryFocus: the focus fell on a container when the pressed button left", () => {
  test("a container around the panel is not a control the person moved to", async () => {
    render(<ContainerPanel />);
    await retry();
    expect(document.activeElement === screen.getByRole("button", { name: "First" })).toBe(true);
  });
});

/** A Retry that ends while the person is on a custom widget (a tab stop that is not a native control). */
function WidgetPanel() {
  const retryFocus = useRetryFocus();
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          void retryFocus.retry(async () => {
            (document.querySelector("[role=combobox]") as HTMLElement).focus();
          })
        }
      >
        Retry
      </button>
      <div role="combobox" aria-expanded="false" aria-controls="x" tabIndex={0}>
        Pick
      </div>
      <div ref={retryFocus.holder} tabIndex={-1}>
        <button type="button">First</button>
      </div>
    </div>
  );
}

describe("useRetryFocus: a custom widget the person moved to", () => {
  test("a combobox outside the panel keeps the focus", async () => {
    render(<WidgetPanel />);
    await retry();
    expect(document.activeElement === screen.getByRole("combobox")).toBe(true);
  });
});
