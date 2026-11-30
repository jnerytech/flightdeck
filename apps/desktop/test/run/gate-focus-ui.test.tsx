import { afterEach, describe, expect, test } from "bun:test";
import type { StepRun, WorkflowRun } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const { useState } = await import("react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { RunTimeline } = await import("../../src/features/runenv/run-timeline.tsx");

afterEach(cleanup);

const step = (stepId: string, status: StepRun["status"]) =>
  ({
    stepId,
    attempt: 1,
    type: "gate",
    status,
    sessionId: null,
    output: null,
    exitCode: null,
    note: null,
    message: `Is ${stepId} fine?`,
    usage: null,
    startedAt: "2026-11-08T10:00:00.000Z",
    endedAt: status === "waiting" ? null : "2026-11-08T10:05:00.000Z",
  }) as StepRun;

const runOf = (steps: StepRun[]) =>
  ({
    id: "r1",
    cardId: "c1",
    workflowName: "feature",
    workflowHash: "h",
    status: "running",
    statusReason: null,
    reasonKey: null,
    reasonParams: null,
    budget: {},
    usage: { turns: 0, minutes: 0, costUsd: 0 },
    inputs: {},
    startedAt: "2026-11-08T10:00:00.000Z",
    endedAt: null,
    steps,
    quotaUntil: null,
  }) as unknown as WorkflowRun;

/** The host's answers, held until the test lets them land: `land(true)` is a refusal, `land(false)` an accepted answer. */
function hold() {
  const landing: Array<(refused: boolean) => void> = [];
  return {
    landing,
    land: (refused: boolean) => act(async () => landing.shift()?.(refused)),
  };
}

function Harness(
  props: Readonly<{
    ids: string[];
    answers: ReturnType<typeof hold>["landing"];
    /** Lets the test answer a gate from outside, as another client of the host would. */
    api: { complete?: (id: string) => void };
  }>,
) {
  const [answered, setAnswered] = useState<string[]>([]);
  props.api.complete = (id) => setAnswered((now) => [...now, id]);
  const steps = props.ids.map((id) => step(id, answered.includes(id) ? "completed" : "waiting"));
  return (
    <>
      <button type="button">elsewhere</button>
      <RunTimeline
        run={runOf(steps)}
        formatTime={String}
        onOpenStep={() => {}}
        onRespond={(gate) =>
          new Promise<void>((resolve) =>
            props.answers.push((refused) => {
              if (!refused) setAnswered((now) => [...now, gate.stepId]);
              resolve();
            }),
          )
        }
      />
    </>
  );
}

describe.each(["en", "pt-BR"] as const)(
  "gate-focus-ui: the focus after a gate is answered (#5122, %s)",
  (language) => {
    const t = translator(language);
    const gateCard = (id: string) =>
      screen.queryByRole("region", { name: t("runUi.gate", { step: id }) });
    const inside = (id: string) => gateCard(id)?.contains(document.activeElement) === true;
    const title = () =>
      screen.queryByRole("heading", {
        name: t("runUi.title", { name: "feature", status: t("runUi.status.running") }),
      });
    /** Focuses a gate's button the way the keyboard does, then presses it. */
    async function press(id: string, label: "approve" | "deny") {
      const button = within(gateCard(id) as HTMLElement).queryByRole("button", {
        name: t(`approval.${label}`),
      }) as HTMLElement;
      await act(async () => {
        button.focus();
        button.click();
      });
      return button;
    }
    /** A browser drops the focus of a button that turns disabled; happy-dom keeps it, so the test moves it to the body. */
    const dropFocus = () =>
      act(async () => {
        const other = screen.queryByRole("button", { name: "elsewhere" }) as HTMLElement;
        other.focus();
        other.blur();
      });
    function show(ids: string[]) {
      const { landing, land } = hold();
      const api: { complete?: (id: string) => void } = {};
      render(
        <TContext.Provider value={t}>
          <Harness ids={ids} answers={landing} api={api} />
        </TContext.Provider>,
      );
      return Object.assign(land, { complete: (id: string) => act(async () => api.complete?.(id)) });
    }

    test("an answered gate hands the focus to the next gate that waits", async () => {
      const land = show(["a", "b"]);
      await press("a", "approve");
      await land(false);
      expect(gateCard("a")).toBeNull();
      expect(inside("b")).toBe(true);
    });

    test("the last gate hands the focus to the title of the run", async () => {
      const land = show(["a"]);
      await press("a", "deny");
      await land(false);
      expect(gateCard("a")).toBeNull();
      expect(title() !== null && document.activeElement === title()).toBe(true); // NOSONAR
    });

    test("a refused Deny puts the focus back on the gate card", async () => {
      const land = show(["a"]);
      await press("a", "deny");
      // The button turned disabled while the answer was on its way, and a browser drops the focus then.
      await dropFocus();
      await land(true);
      expect(inside("a")).toBe(true);
    });

    test("a focus the person moved elsewhere stays there", async () => {
      const land = show(["a", "b"]);
      await press("a", "approve");
      const elsewhere = screen.queryByRole("button", { name: "elsewhere" }) as HTMLElement;
      await act(async () => elsewhere.focus());
      await land(false);
      expect(document.activeElement === elsewhere).toBe(true); // NOSONAR
    });
    test("an answered gate hands the focus to the gate after it, not the first one", async () => {
      const land = show(["a", "b", "c"]);
      await press("b", "approve");
      await land(false);
      expect(inside("c")).toBe(true);
    });

    test("a focus dropped after a refusal stays dropped when the gate leaves later", async () => {
      const land = show(["a", "b"]);
      await press("a", "deny");
      await dropFocus();
      await land(true);
      // The person clicks the empty page; later another client answers the gate.
      await dropFocus();
      await land.complete("a");
      expect(document.activeElement === document.body).toBe(true); // NOSONAR
    });
  },
);
