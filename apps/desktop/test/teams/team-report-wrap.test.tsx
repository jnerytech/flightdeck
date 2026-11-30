import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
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

/** One unbroken word, as a report that quotes a link or a path is. */
const WORD = `https://example.test/${"review-notes-".repeat(8)}done`;
const REPORTED = "2026-11-08T10:00:00.000Z";

const member = (name: string, role: string, extra: object) => ({
  name,
  role,
  persona: null,
  model: null,
  cardId: null,
  sessionId: null,
  address: null,
  sessionState: null,
  ...extra,
});
const TEAM = {
  id: "t1",
  name: "login",
  projectId: "p1",
  goal: "Implement the login.",
  coordinator: "s-c",
  checks: [],
  state: "active",
  pausedBy: null,
  instructionsVersion: "2",
  createdAt: REPORTED,
  members: [member("login 1", "worker", { sessionId: "s-w", sessionState: "idle", number: 1 })],
};

const LANGUAGES = [
  { language: "en", row: "Team login" },
  { language: "pt-BR", row: "Time login" },
] as const;

// happy-dom has no layout: the rule is read from the classes, as the other wrap tests do (#4548).
describe("a member's last report keeps a long word inside its box (#5095)", () => {
  for (const { language, row } of LANGUAGES) {
    test(`${language}: the report line carries a wrapping class`, async () => {
      const host = await fakeHostStore(
        {
          "teams.list": () => ({ teams: [TEAM] }),
          "teams.status": () => ({
            team: TEAM,
            messages: 1,
            members: TEAM.members.map((m) => ({
              ...m,
              lastReport: { text: WORD, at: REPORTED },
              sent: 1,
              received: 0,
            })),
          }),
        },
        { hostId: "h1", features: ["teams"], language, fallback: null },
      );
      host.store.i18n.start();
      host.store.projectList.load = async () => null;
      render(
        <TooltipProvider>
          <TeamsPage store={host.store} go={() => {}} />
        </TooltipProvider>,
      );
      const report = () =>
        Array.from(screen.queryByRole("listitem", { name: row })?.querySelectorAll("p") ?? []).find(
          (el) => el.textContent?.includes(WORD),
        );
      await settleMaybe(() => report() !== undefined, 3000);
      expect(report()).not.toBeUndefined();
      const classes = report()?.className.split(/\s+/) ?? [];
      expect(
        classes.includes("wrap-anywhere"),
        `the report line's classes are "${report()?.className}"`,
      ).toBe(true);
    });
  }
});
