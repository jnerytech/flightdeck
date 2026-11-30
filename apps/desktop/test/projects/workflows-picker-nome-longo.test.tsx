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
const OPEN = { en: `Workflows of ${LONG}`, "pt-BR": `Workflows de ${LONG}` };

// Issue #5177: the Workflows picker's row was one flex line with no wrap, so a long name or path ran
// past the window at 360 px. happy-dom has no layout: the classes are the rules the Projects screen uses.
describe.each(["en", "pt-BR"] as const)(
  "workflows picker: a long project name and path (%s)",
  (language) => {
    test("the row wraps the button and the path as a row of the Projects screen does", async () => {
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
            focus="workflows"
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
      const head = open?.closest("[data-slot='project-head']") ?? null;
      expect(open?.classList.contains("wrap-button")).toBe(true);
      expect(head?.classList.contains("project-head")).toBe(true);
      const path = head?.querySelector("[data-slot='project-path']");
      expect(path?.classList.contains("project-path")).toBe(true);
      expect(path?.textContent).toBe(`${api.path} · main`);
    });
  },
);
