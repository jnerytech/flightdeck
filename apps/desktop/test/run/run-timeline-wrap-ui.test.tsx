import { afterEach, describe, expect, test } from "bun:test";
import type { StepRun, WorkflowRun } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { RunTimeline } = await import("../../src/features/runenv/run-timeline.tsx");

afterEach(cleanup);

// One word each, no space: the only way to fit a narrow window is to break inside it.
const STEP_ID = "approve-the-production-database-migration-before-the-release-goes-out";
const QUESTION = `Check https://example.com/${"some/very/long/path/".repeat(4)}for-the-release`;
const BREAKS = /\b(?:wrap-anywhere|break-all|break-words)\b/;

const gate = {
  stepId: STEP_ID,
  attempt: 1,
  type: "gate",
  status: "waiting",
  sessionId: null,
  output: null,
  exitCode: null,
  note: null,
  message: QUESTION,
  usage: null,
  startedAt: "2026-11-08T10:00:00.000Z",
  endedAt: null,
} as StepRun;
const run = {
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
  steps: [gate],
  quotaUntil: null,
} as unknown as WorkflowRun;

describe.each(["en", "pt-BR"] as const)(
  "run-timeline-wrap-ui: long text of a gate breaks inside the card (#5113, %s)",
  (language) => {
    const show = () =>
      render(
        <TContext.Provider value={translator(language)}>
          <RunTimeline
            run={run}
            formatTime={String}
            onOpenStep={() => {}}
            onRespond={() => undefined}
          />
        </TContext.Provider>,
      );

    test("a step line that opens nothing breaks a long step id", () => {
      show();
      const line = [...document.querySelectorAll("li > span")].find((span) =>
        span.textContent?.startsWith(STEP_ID),
      );
      expect({
        shown: line !== undefined,
        breaks: BREAKS.test(line?.getAttribute("class") ?? ""),
      }).toEqual({ shown: true, breaks: true });
    });

    test("a step line that opens its output breaks a long step id", () => {
      const opens = { ...gate, type: "check", status: "completed" } as StepRun;
      render(
        <TContext.Provider value={translator(language)}>
          <RunTimeline
            run={{ ...run, steps: [opens] } as WorkflowRun}
            formatTime={String}
            onOpenStep={() => {}}
          />
        </TContext.Provider>,
      );
      const button = screen.queryAllByRole("button")[0];
      expect({
        shown: button?.textContent?.startsWith(STEP_ID),
        breaks: BREAKS.test(button?.getAttribute("class") ?? ""),
      }).toEqual({ shown: true, breaks: true });
    });

    test("the question of a waiting gate breaks a long link", () => {
      show();
      const question = screen.queryByText(QUESTION);
      expect({
        shown: question !== null,
        breaks: BREAKS.test(question?.getAttribute("class") ?? ""),
      }).toEqual({ shown: true, breaks: true });
    });
  },
);
