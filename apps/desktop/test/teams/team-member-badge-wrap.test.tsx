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

/** One unbroken word each: a persona has a name the person chose, a model an alias with no spaces. */
const PERSONA = `reviewer-${"of-the-deploy-pipeline-".repeat(4)}end`;
const MODEL = `claude-${"experimental-".repeat(5)}alias`;
const CREATED = "2026-11-08T10:00:00.000Z";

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
  createdAt: CREATED,
  members: [
    {
      name: "login 1",
      role: "worker",
      persona: PERSONA,
      model: MODEL,
      cardId: null,
      sessionId: "s-w",
      address: null,
      sessionState: "idle",
      number: 1,
    },
  ],
};

const LANGUAGES = [
  { language: "en", row: "Team login" },
  { language: "pt-BR", row: "Time login" },
] as const;

/** The shared rule that lets a badge break inside a word instead of running past its box. */
const WRAPS = /\bwrap-badge\b/;

// happy-dom has no layout: the rule is read from the classes, as the other wrap tests do (#4548).
describe.each(LANGUAGES)(
  "a worker's persona and model badges stay inside its member row (#5399, $language)",
  ({ language, row }) => {
    test("both badges carry the wrapping rule", async () => {
      const host = await fakeHostStore(
        { "teams.list": () => ({ teams: [TEAM] }) },
        { hostId: "h1", features: ["teams"], language, fallback: null },
      );
      host.store.i18n.start();
      host.store.projectList.load = async () => null;
      render(
        <TooltipProvider>
          <TeamsPage store={host.store} go={() => {}} />
        </TooltipProvider>,
      );
      const badge = (text: string) =>
        Array.from(
          screen.queryByRole("listitem", { name: row })?.querySelectorAll("span") ?? [],
        ).find((el) => el.getAttribute("data-slot") === "badge" && el.textContent === text);
      await settleMaybe(() => badge(PERSONA) !== undefined && badge(MODEL) !== undefined, 3000);
      expect({
        personaFound: badge(PERSONA) !== undefined,
        personaWraps: WRAPS.test(badge(PERSONA)?.className ?? ""),
        modelFound: badge(MODEL) !== undefined,
        modelWraps: WRAPS.test(badge(MODEL)?.className ?? ""),
      }).toEqual({ personaFound: true, personaWraps: true, modelFound: true, modelWraps: true });
    });
  },
);
