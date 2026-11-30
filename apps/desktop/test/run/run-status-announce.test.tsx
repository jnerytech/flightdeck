import { afterEach, describe, expect, test } from "bun:test";
import type { WorkflowRun } from "@flightdeck/protocol";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { cleanup, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { RunTimeline } = await import("../../src/features/runenv/run-timeline.tsx");

afterEach(cleanup);

const START = "2026-11-08T10:00:00.000Z";
const run = (status: WorkflowRun["status"], id = "r1"): WorkflowRun =>
  ({
    id,
    cardId: "c1",
    workflowName: "feature",
    workflowHash: "h",
    status,
    statusReason: null,
    reasonKey: null,
    reasonParams: null,
    budget: {},
    usage: { turns: 0, minutes: 0, costUsd: 0 },
    inputs: {},
    startedAt: START,
    endedAt: status === "running" ? null : START,
    steps: [],
    quotaUntil: null,
  }) as WorkflowRun;

async function storeIn(lang: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  await store.i18n.setLang(lang);
  return store;
}

/** What the live regions of the run say right now. */
const said = () =>
  screen
    .queryAllByRole("status")
    .map((el) => el.textContent ?? "")
    .filter((text) => text !== "");

test("the English title reads as the run's name and status", async () => {
  const store = await storeIn("en");
  const { rerender } = render(
    <TContext.Provider value={store.i18n.t}>
      <RunTimeline run={run("running")} onOpenStep={() => {}} formatTime={String} />
    </TContext.Provider>,
  );
  rerender(
    <TContext.Provider value={store.i18n.t}>
      <RunTimeline run={run("completed")} onOpenStep={() => {}} formatTime={String} />
    </TContext.Provider>,
  );
  expect(said()).toEqual(["Workflow feature · completed"]);
});

describe.each(["en", "pt-BR"] as const)("a run status change is announced (#5410, %s)", (lang) => {
  const view = (
    store: Awaited<ReturnType<typeof storeIn>>,
    status: WorkflowRun["status"],
    id = "r1",
  ) => (
    <TContext.Provider value={store.i18n.t}>
      <RunTimeline run={run(status, id)} onOpenStep={() => {}} formatTime={String} />
    </TContext.Provider>
  );

  test("a status change is said once, as the run's title", async () => {
    const store = await storeIn(lang);
    const { t } = store.i18n;
    const { rerender } = render(view(store, "running"));
    const before = said();
    rerender(view(store, "completed"));
    expect({ before, after: said() }).toEqual({
      before: [],
      after: [t("runUi.title", { name: "feature", status: t("runUi.status.completed") })],
    });
  });

  test("the same status pushed again says the same thing, once", async () => {
    const store = await storeIn(lang);
    const { rerender } = render(view(store, "running"));
    rerender(view(store, "completed"));
    const first = said();
    rerender(view(store, "completed"));
    expect({ first: first.length, again: said() }).toEqual({ first: 1, again: first });
  });

  test("another run in the same place is not announced as a change", async () => {
    const store = await storeIn(lang);
    const { rerender } = render(view(store, "running"));
    rerender(view(store, "completed"));
    rerender(view(store, "failed", "r2"));
    expect(said()).toEqual([]);
  });

  test("a run that is already over says nothing when it opens", async () => {
    const store = await storeIn(lang);
    render(view(store, "failed"));
    expect(said()).toEqual([]);
  });
});
