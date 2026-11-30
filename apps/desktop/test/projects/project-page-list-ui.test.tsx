import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { useSyncExternalStore } from "react";
import { en } from "../../src/i18n/en.ts";
import { ptBR } from "../../src/i18n/pt-BR.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settle, settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ProjectPage } = await import("../../src/features/projects/project.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const PROJECT = {
  id: "p1",
  name: "api",
  path: "/work/api",
  baseBranch: "main",
  projectKey: "k:api",
};
const LISTED = { projects: [PROJECT], maxParallelRuns: 3 };
const OTHER = { projects: [{ ...PROJECT, id: "p2", name: "web" }], maxParallelRuns: 3 };

type Store = Awaited<ReturnType<typeof fakeHostStore>>["store"];

/** The page as the route draws it: it follows the store, so a list that arrives redraws it. */
function Route(props: Readonly<{ store: Store }>) {
  const state = useSyncExternalStore(props.store.subscribe, props.store.getState);
  return (
    <TContext.Provider value={props.store.i18n.t}>
      <ProjectPage store={props.store} state={state} hostId="h1" projectId="p1" go={() => {}} />
    </TContext.Provider>
  );
}

/** The project "p1" of the host "alfa", whose `project.list` answers what `answer` says right now. */
async function open(language: "en" | "pt-BR", answer: { now: () => unknown }) {
  const host = await fakeHostStore(
    { "project.list": () => answer.now() },
    { hostId: "h1", language, fallback: null },
  );
  host.store.i18n.start();
  host.store.sessionLists.refresh = (async () => {}) as never;
  render(<Route store={host.store} />);
  return host.store;
}

const press = (button: HTMLElement) =>
  act(async () => {
    button.focus();
    fireEvent.click(button);
  });

for (const [language, words] of [
  ["en", en],
  ["pt-BR", ptBR],
] as const) {
  const loading = () =>
    screen.queryByRole("status", { name: words.states.loadingProjects }) !== null;
  const notHere = () => screen.queryByText(words.projectPage.notHere) !== null;
  const retry = () => screen.queryByRole("button", { name: words.projectsUi.retry });
  const failed = () => screen.queryByRole("alert")?.textContent === words.projectsUi.readFailed;

  describe(`project page: the host's project list (${language}, #5176)`, () => {
    test("while the list is unread it says it is loading, not that the project is missing", async () => {
      await open(language, { now: () => new Promise(() => {}) });
      await settleMaybe(loading);
      expect(loading()).toBe(true);
      expect(notHere()).toBe(false);
    });

    test("a refused list says so with Try again, not that the project is missing", async () => {
      await open(language, { now: () => null });
      await settleMaybe(failed);
      expect(failed()).toBe(true);
      expect(retry()).not.toBeNull();
      expect(notHere()).toBe(false);
    });

    test("Try again that brings the list in shows the project and puts the focus on the page title", async () => {
      const answer = { now: (): unknown => null };
      await open(language, answer);
      await settle(() => retry() !== null);
      answer.now = () => LISTED;
      await press(retry() as HTMLElement);
      await settle(() => screen.queryByRole("alert") === null);
      const title = document.querySelector("[data-slot=page-title]");
      expect(title?.textContent).toBe("api");
      expect(document.activeElement === title).toBe(true);
    });

    test("Try again refused again keeps the notice and the focus on Try again", async () => {
      const answer = { now: (): unknown => null };
      await open(language, answer);
      await settle(() => retry() !== null);
      await press(retry() as HTMLElement);
      await settleMaybe(() => retry() !== null && document.activeElement === retry());
      expect(failed()).toBe(true);
      expect(document.activeElement === retry()).toBe(true);
    });

    test("a list that was read and lacks the project says the project is not on the host", async () => {
      await open(language, { now: () => OTHER });
      await settleMaybe(notHere);
      expect(notHere()).toBe(true);
      expect(retry()).toBeNull();
    });
  });
}
