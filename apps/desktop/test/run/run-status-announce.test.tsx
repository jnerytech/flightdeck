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
const run = (status: WorkflowRun["status"]): WorkflowRun =>
  ({
    id: "r1",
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

describe.each(["en", "pt-BR"] as const)("a run that ends is announced (#5410, %s)", (lang) => {
  const view = (store: Awaited<ReturnType<typeof storeIn>>, status: WorkflowRun["status"]) => (
    <TContext.Provider value={store.i18n.t}>
      <RunTimeline run={run(status)} onOpenStep={() => {}} formatTime={String} />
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

  test("a run that is already over says nothing when it opens", async () => {
    const store = await storeIn(lang);
    render(view(store, "failed"));
    expect(said()).toEqual([]);
  });
});
