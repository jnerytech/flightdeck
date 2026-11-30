import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TeamsPage } = await import("../../src/features/teams/page.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: { running: "Running", waiting: "Needs you", said: "w1: Needs you" },
  "pt-BR": { running: "Rodando", waiting: "Esperando você", said: "w1: Esperando você" },
};

const member = (name: string, role: string, sessionState: string | null) => ({
  name,
  role,
  persona: null,
  model: null,
  cardId: null,
  sessionId: sessionState ? `s-${name}` : null,
  address: null,
  sessionState,
});

/**
 * #5451: a worker's state is plain text, so a change on screen is not said. Each member row keeps
 * an empty `output` and fills it with "{name}: {state}" after the state changes.
 */
async function openTeam(language: "en" | "pt-BR") {
  const team = {
    id: "t1",
    name: "login",
    projectId: "p1",
    goal: "ship it",
    coordinator: "coord",
    checks: [],
    state: "active",
    pausedBy: null,
    instructionsVersion: "1",
    createdAt: "2026-11-13T00:00:00Z",
    members: [member("coord", "coordinator", "idle"), member("w1", "worker", "running")],
  };
  const host = await fakeHostStore(
    { "teams.list": () => ({ teams: [team] }) },
    { hostId: "h1", features: ["teams"], language, fallback: null },
  );
  host.store.i18n.start();
  host.store.projectList.load = async () => null;
  render(
    <TooltipProvider>
      <TeamsPage store={host.store} go={() => {}} />
    </TooltipProvider>,
  );
  const words = WORDS[language];
  await settleMaybe(() => screen.queryByText(words.running) !== null, 3000);
  const change = async (state: string) => {
    const worker = team.members[1];
    if (worker) worker.sessionState = state;
    await act(async () => {
      host.store.teams.onFrame("h1", { type: "teams.updated", team, reason: null } as never);
    });
  };
  return { words, change };
}

const heard = (name: string) =>
  document.querySelector(`[data-member='${name}'] [data-slot='member-state']`);

describe.each(["en", "pt-BR"] as const)("worker state line (%s)", (language) => {
  test("an empty output is in the row before any change", async () => {
    await openTeam(language);
    expect([heard("w1")?.tagName, heard("w1")?.textContent]).toEqual(["OUTPUT", ""]);
  });

  test("a change of the worker's state is said by that output", async () => {
    const { words, change } = await openTeam(language);
    await change("waiting");
    await settleMaybe(() => heard("w1")?.textContent === words.said, 3000);
    expect(heard("w1")?.textContent).toBe(words.said);
  });

  test("a reload with the same state says nothing", async () => {
    const { words, change } = await openTeam(language);
    await change("running");
    await settleMaybe(() => screen.queryByText(words.running) !== null, 3000);
    expect(heard("w1")?.textContent).toBe("");
  });
});
