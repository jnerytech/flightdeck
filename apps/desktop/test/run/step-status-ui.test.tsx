import { afterEach, describe, expect, test } from "bun:test";
import type { StepRun, WorkflowRun } from "@flightdeck/protocol";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { cleanup, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { RunTimeline } = await import("../../src/features/runenv/run-timeline.tsx");
const { CardWork } = await import("../../src/features/board/card-work.tsx");

afterEach(cleanup);

const START = "2026-11-08T10:00:00.000Z";
const step = (over: Partial<StepRun>): StepRun => ({
  stepId: "lint",
  attempt: 1,
  type: "check",
  status: "running",
  sessionId: null,
  output: null,
  exitCode: null,
  note: null,
  message: null,
  usage: null,
  startedAt: START,
  endedAt: null,
  ...over,
});
const run = (steps: StepRun[]): WorkflowRun =>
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
    startedAt: START,
    endedAt: null,
    steps,
    quotaUntil: null,
  }) as WorkflowRun;

async function storeIn(lang: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  await store.i18n.setLang(lang);
  return store;
}

describe("the accessible name of an opened step says its status (#4540)", () => {
  test.each([
    ["en", "Open step lint: failed", "Open step lint (attempt 2): running"],
    ["pt-BR", "Abrir etapa lint: falhou", "Abrir etapa lint (tentativa 2): em andamento"],
  ] as const)("%s", async (lang, failed, second) => {
    const store = await storeIn(lang);
    render(
      <TContext.Provider value={store.i18n.t}>
        <RunTimeline
          run={run([
            step({ status: "failed", endedAt: START }),
            step({ attempt: 2, status: "running" }),
          ])}
          onOpenStep={() => {}}
          formatTime={String}
        />
      </TContext.Provider>,
    );
    expect(screen.queryByRole("button", { name: failed }) !== null).toBe(true);
    expect(screen.queryByRole("button", { name: second }) !== null).toBe(true);
  });
});

describe("a check with no exit code yet says what its step is doing (#4541)", () => {
  async function opened(lang: "en" | "pt-BR", over: Partial<StepRun>) {
    const store = await storeIn(lang);
    const card = { id: "c1", projectId: "p1", title: "Cart", worktreePath: null } as never;
    const { container } = render(
      <TContext.Provider value={store.i18n.t}>
        <CardWork
          store={store}
          hostId="h"
          card={card}
          tab="conversation"
          onTab={() => {}}
          openedStep={step(over)}
          stepSession={null}
          session={null}
          alwaysAllow={false}
          withReview={false}
          withSecondOpinion={false}
        />
      </TContext.Provider>,
    );
    return container.querySelector("p")?.textContent ?? "";
  }

  test.each([
    ["en", "running"],
    ["pt-BR", "em andamento"],
  ] as const)("%s: the header is the step's status", async (lang, status) => {
    expect(await opened(lang, {})).toBe(status);
  });

  test.each([
    ["en", "exit code 0"],
    ["pt-BR", "código 0"],
  ] as const)("%s: a check that ended keeps its exit code, 0 included", async (lang, text) => {
    expect(await opened(lang, { status: "completed", exitCode: 0, output: "ok" })).toBe(text);
  });
});
