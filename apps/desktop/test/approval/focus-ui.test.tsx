import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { useState } from "react";
import { liveScreen, registerDom } from "../dom.ts";
import { settle, settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ApprovalCard } = await import("../../src/features/permissions/approval-card.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);
const t = translator("en");

/**
 * #1546 (round 14 of #168): Approve on a card's request removed the button that had the focus and the
 * page body got it. The focus goes to what comes next: the next request waiting, or, with none, the
 * answered request, which says what was decided.
 */
const request = (id: string, tool: string) => ({
  requestId: id,
  toolName: tool,
  input: { command: `${tool} ${id}` },
  cwd: "/w",
  createdAt: null,
});

function Harness(props: Readonly<{ elsewhere?: string[] }>) {
  const [done, setDone] = useState<string[]>([]);
  const answered = [...done, ...(props.elsewhere ?? [])];
  return (
    <TContext.Provider value={t}>
      {[request("r1", "Bash"), request("r2", "Edit")].map((r) => (
        <ApprovalCard
          key={r.requestId}
          request={r}
          t={t}
          nowMs={0}
          {...(answered.includes(r.requestId)
            ? { resolution: { decision: "allow" as const } }
            : {})}
          onRespond={() => setDone((all) => [...all, r.requestId])}
        />
      ))}
    </TContext.Provider>
  );
}

/** One question for the person, answered in place. */
function Asking() {
  const [done, setDone] = useState(false);
  return (
    <TContext.Provider value={t}>
      <ApprovalCard
        request={{
          requestId: "q1",
          toolName: "AskUserQuestion",
          input: {
            questions: [
              {
                question: "Which database?",
                header: "Database",
                multiSelect: false,
                options: [{ label: "SQLite", description: "Embedded" }],
              },
            ],
          },
          cwd: "/w",
          createdAt: null,
        }}
        t={t}
        nowMs={0}
        {...(done ? { resolution: { decision: "allow" as const } } : {})}
        onRespond={() => setDone(true)}
      />
    </TContext.Provider>
  );
}

const card = (id: string) =>
  document.querySelector<HTMLElement>(`[data-slot="approval-card"][data-request-id="${id}"]`);
const approveIn = (id: string) =>
  card(id)?.querySelector<HTMLButtonElement>("button:not([disabled])") ?? null;

describe("approval-focus-ui: after Approve the focus goes to what comes next (#1546)", () => {
  test("with another request waiting, it goes to that request", async () => {
    render(<Harness />);
    const first = approveIn("r1");
    expect(first?.textContent).toBe("Approve");
    first?.focus();
    await act(async () => {
      if (first) fireEvent.click(first);
    });
    await settle(() => document.activeElement === card("r2"), 5000, "focus on the next request");
    expect(document.activeElement === card("r2")).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
  });

  test("with none waiting, it goes to the request just answered, which says what was decided", async () => {
    render(<Harness />);
    const second = approveIn("r2");
    second?.focus();
    await act(async () => {
      if (second) fireEvent.click(second);
    });
    // r1 still waits, so the first answer goes there; answer it too.
    await settle(() => document.activeElement === card("r1"), 5000, "focus on the other request");
    const first = approveIn("r1");
    first?.focus();
    await act(async () => {
      if (first) fireEvent.click(first);
    });
    await settle(
      () => document.activeElement === card("r1"),
      5000,
      "focus on the answered request",
    );
    expect(document.activeElement?.textContent?.includes("approved")).toBe(true);
  });

  test("a request answered somewhere else takes no focus from where the person is", async () => {
    const { rerender } = render(<Harness />);
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    elsewhere.focus();
    // Another screen answers the first request: only its `resolution` arrives, no click here.
    rerender(<Harness elsewhere={["r1"]} />);
    await act(async () => {});
    const kept = document.activeElement === elsewhere;
    elsewhere.remove();
    expect([kept, card("r1")?.getAttribute("data-state")]).toEqual([true, "answered"]);
  });

  test("an answered question, with no other request waiting, takes the focus: the summary of what was answered", async () => {
    render(<Asking />);
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: /SQLite/ }));
    });
    const send = screen.getByRole("button", { name: "Send answers" });
    send.focus();
    await act(async () => {
      fireEvent.click(send);
    });
    const answered = () => document.querySelector<HTMLElement>("[data-answered]");
    await settle(
      () => document.activeElement === answered(),
      5000,
      "focus on the answered question",
    );
    expect(document.activeElement?.textContent?.includes("Database")).toBe(true);
  });
});

/**
 * #4583: a refused answer leaves the card waiting with its buttons enabled again, but the browser had
 * dropped the focus of the button that went disabled. The card takes it back, unless the person moved it.
 */
describe("approval-focus-ui: a refused answer gives the focus back to the request that still waits (#4583)", () => {
  /** One card whose answer stays pending until `finish` settles it, as a slow host does. */
  function slowCard() {
    let finish: (value: unknown) => void = () => {};
    let fail: (error: Error) => void = () => {};
    render(
      <TContext.Provider value={t}>
        <ApprovalCard
          request={request("r1", "Bash")}
          t={t}
          nowMs={0}
          onRespond={() => {
            // Chromium drops the focus of a button that turns disabled; happy-dom keeps it, and cannot blur a disabled button.
            (document.activeElement as HTMLElement | null)?.blur();
            return new Promise((resolve, reject) => {
              finish = resolve;
              fail = reject;
            });
          }}
        />
      </TContext.Provider>,
    );
    return { finish: (v: unknown) => finish(v), fail: (e: Error) => fail(e) };
  }

  /** Presses Approve with the keyboard focus on it. */
  async function pressApprove() {
    const approve = approveIn("r1") as HTMLButtonElement;
    approve.focus();
    await act(async () => {
      fireEvent.click(approve);
    });
  }

  test("a refusal that comes back as a result", async () => {
    const answer = slowCard();
    await pressApprove();
    await act(async () => answer.finish({ ok: false, reason: "no such request" }));
    const back = await settleMaybe(() => document.activeElement === card("r1"), 1000);
    expect(back).toBe(true);
  });

  test("a refusal that is thrown", async () => {
    const answer = slowCard();
    await pressApprove();
    await act(async () => answer.fail(new Error("host gone")));
    const back = await settleMaybe(() => document.activeElement === card("r1"), 1000);
    expect(back).toBe(true);
  });

  test("a focus the person moved meanwhile stays where it is", async () => {
    const answer = slowCard();
    await pressApprove();
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    elsewhere.focus();
    await act(async () => answer.finish({ ok: false, reason: "no such request" }));
    const kept = document.activeElement === elsewhere;
    elsewhere.remove();
    expect(kept).toBe(true);
  });
});
