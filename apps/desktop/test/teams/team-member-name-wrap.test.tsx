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

/** One unbroken word each: the host names a worker after its team, and a team after its goal (a URL, a path). */
const WITH_SESSION = `https://example.test/${"deploy-pipeline-".repeat(5)}run-1`;
const NO_SESSION = `https://example.test/${"deploy-pipeline-".repeat(5)}run-2`;
const CREATED = "2026-11-08T10:00:00.000Z";

const member = (name: string, extra: object) => ({
  name,
  role: "worker",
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
  createdAt: CREATED,
  members: [
    member(WITH_SESSION, { sessionId: "s-w", sessionState: "idle", number: 1 }),
    member(NO_SESSION, { number: 2 }),
  ],
};

const LANGUAGES = [
  { language: "en", row: "Team login" },
  { language: "pt-BR", row: "Time login" },
] as const;

/** The classes that let a name break inside a word: the text's own, or the shared wrap-button of a button (#4269). */
const BREAKS = /\b(?:wrap-anywhere|wrap-button)\b/;
const WRAPS_LINES = /\bwrap-button\b/;

// happy-dom has no layout: the rule is read from the classes, as the other wrap tests do (#4548).
describe.each(LANGUAGES)(
  "a worker's long name stays inside its member row (#5395, $language)",
  ({ language, row }) => {
    test("the name's button and the plain name both break inside the word", async () => {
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
      const named = (name: string) =>
        Array.from(
          screen.queryByRole("listitem", { name: row })?.querySelectorAll("button, strong") ?? [],
        ).find((el) => el.textContent === name);
      await settleMaybe(
        () => named(WITH_SESSION) !== undefined && named(NO_SESSION) !== undefined,
        3000,
      );
      const button = named(WITH_SESSION);
      const plain = named(NO_SESSION);
      expect({
        buttonFound: button?.tagName === "BUTTON",
        buttonBreaks: BREAKS.test(button?.className ?? ""),
        buttonWraps: WRAPS_LINES.test(button?.className ?? ""),
        plainFound: plain?.tagName === "STRONG",
        plainBreaks: BREAKS.test(plain?.className ?? ""),
      }).toEqual({
        buttonFound: true,
        buttonBreaks: true,
        buttonWraps: true,
        plainFound: true,
        plainBreaks: true,
      });
    });
  },
);
