import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TeamsPage } = await import("../../src/features/teams/page.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/** One unbroken word, as a team named after a URL or a path is (the host names a team after 40 characters of its goal). */
const NAME = `https://example.test/${"deploy-pipeline-".repeat(6)}run`;

async function openTeam() {
  const host = await fakeHostStore(
    {
      "teams.list": () => ({
        teams: [
          {
            id: "t1",
            name: NAME,
            projectId: "p1",
            goal: "ship it",
            coordinator: "coord",
            checks: [],
            state: "active",
            pausedBy: null,
            instructionsVersion: "1",
            createdAt: "2026-11-13T00:00:00Z",
            members: [],
          },
        ],
      }),
    },
    { hostId: "h1", features: ["teams"], language: "en", fallback: null },
  );
  host.store.i18n.start();
  host.store.projectList.load = async () => null;
  render(
    <TooltipProvider>
      <TeamsPage store={host.store} go={() => {}} />
    </TooltipProvider>,
  );
  await settleMaybe(() => screen.queryByRole("listitem", { name: `Team ${NAME}` }) !== null, 3000);
}

// happy-dom has no layout: the rule is read from the classes, as the other wrap tests do (#4548).
test("a long team name wraps inside its card instead of pushing past it", async () => {
  await openTeam();
  const row = screen.getByRole("listitem", { name: `Team ${NAME}` });
  const name = Array.from(row.querySelectorAll("strong")).find((el) => el.textContent === NAME);
  const classes = name?.className.split(/\s+/) ?? [];
  expect(
    [classes.includes("min-w-0"), classes.includes("wrap-anywhere")],
    `the team name's classes are "${name?.className}"`,
  ).toEqual([true, true]);
});
