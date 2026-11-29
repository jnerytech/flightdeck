import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settle } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ProjectsPage } = await import("../../src/features/projects/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

// A folder name a person chose: 80 characters with no space to break at.
const LONG = "client-portal-".repeat(5).concat("backend");
const api = {
  id: "p1",
  name: LONG,
  path: `/work/${LONG}`,
  baseBranch: "main",
  projectKey: "k:long",
};
const OPEN = { en: `Open the board of ${LONG}`, "pt-BR": `Abrir board de ${LONG}` };

// Issue #4945: the vendored button is nowrap and does not shrink, so the name ran past the row at
// 360 px. happy-dom has no layout: `wrap-button` (pinned by test/layout/wrap-button.test.ts) wraps it.
describe.each(["en", "pt-BR"] as const)(
  "host projects page: a long project name (%s)",
  (language) => {
    test("the button that opens its board wraps the name inside the row", async () => {
      const host = await fakeHostStore(
        { "project.list": () => ({ projects: [api], maxParallelRuns: 3 }) },
        { hostId: "h1", language, fallback: {} },
      );
      host.store.i18n.start();
      render(
        <TContext.Provider value={host.store.i18n.t}>
          <ProjectsPage
            store={host.store}
            hostId="h1"
            hostName="alfa"
            onOpenBoard={() => {}}
            onOpenWorkflows={() => {}}
            automations={false}
            onOpenAutomations={() => {}}
            actions={false}
            onOpenActions={() => {}}
            rules={false}
            agent={false}
            onOpenAgent={() => {}}
          />
        </TContext.Provider>,
      );
      await settle(
        () => screen.queryByRole("button", { name: OPEN[language] }) !== null,
        3000,
        "the loaded list",
      );
      const open = screen.queryByRole("button", { name: OPEN[language] });
      expect(open?.classList.contains("wrap-button")).toBe(true);
    });
  },
);
