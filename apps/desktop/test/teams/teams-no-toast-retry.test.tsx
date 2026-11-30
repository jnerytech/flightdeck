import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TeamsPage } = await import("../../src/features/teams/page.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issue #5243: a refused Send to everyone or Create keeps what the person typed, so pressing the form's own
// button again is the retry. A toast Retry would send the command a second time and drop the answer, so
// both commands are asked with `retry: false`.
const WORDS = {
  en: {
    field: "Message to everyone",
    send: "Send to everyone",
    open: "New team",
    goal: "Goal",
    create: "Create and start",
  },
  "pt-BR": {
    field: "Mensagem para todos",
    send: "Mandar a todos",
    open: "Novo time",
    goal: "Objetivo",
    create: "Criar e iniciar",
  },
} as const;

const TEAM = {
  id: "t1",
  name: "login",
  projectId: "p1",
  state: "active",
  goal: "ship it",
  members: [],
};
const PROJECT = { id: "p1", name: "app", path: "/work/app", baseBranch: "main" };

/** The Teams page on a host that refuses (`null`) every `teams.message` and `teams.create`; `asked` has the options each was sent with. */
async function openTeams(language: "en" | "pt-BR") {
  const asked: Array<{ type: string; options: string }> = [];
  const host = await fakeHostStore(
    {
      "teams.list": () => ({ teams: [TEAM] }),
      "project.list": () => ({ projects: [PROJECT] }),
    },
    { hostId: "h1", features: ["teams"], language, fallback: null },
  );
  host.store.i18n.start();
  const real = host.store.hostCommand.bind(host.store) as (
    hostId: string,
    type: string,
    payload: unknown,
    options?: unknown,
  ) => Promise<unknown>;
  host.store.hostCommand = ((hostId: string, type: string, payload: unknown, options?: unknown) => {
    if (type === "teams.message" || type === "teams.create") {
      asked.push({ type, options: JSON.stringify(options) });
    }
    return real(hostId, type, payload, options);
  }) as never;
  render(
    <TooltipProvider>
      <TeamsPage store={host.store} go={() => {}} />
    </TooltipProvider>,
  );
  return { words: WORDS[language], asked };
}

const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const type = (label: string, value: string) =>
  act(async () => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  });

describe.each(["en", "pt-BR"] as const)(
  "a refused send or create has no toast retry (%s)",
  (language) => {
    test("Send to everyone is asked with retry false, and the text stays", async () => {
      const { words, asked } = await openTeams(language);
      await settleMaybe(() => screen.queryByLabelText(words.field) !== null, 3000);
      await type(words.field, "stand up");
      await press(words.send);
      await settleMaybe(() => asked.length === 1, 3000);
      expect({
        asked: asked.map((a) => `${a.type} ${a.options}`),
        text: (screen.getByLabelText(words.field) as HTMLInputElement).value,
      }).toEqual({ asked: ['teams.message {"retry":false}'], text: "stand up" });
    });

    test("Create the team is asked with retry false", async () => {
      const { words, asked } = await openTeams(language);
      await settleMaybe(() => screen.queryByRole("button", { name: words.open }) !== null, 3000);
      await press(words.open);
      await settleMaybe(() => screen.queryByLabelText(words.goal) !== null, 3000);
      await type(words.goal, "ship it");
      await settleMaybe(
        () =>
          (screen.queryByRole("button", { name: words.create }) as HTMLButtonElement | null)
            ?.disabled === false,
        3000,
      );
      await press(words.create);
      await settleMaybe(() => asked.length === 1, 3000);
      expect(asked.map((a) => `${a.type} ${a.options}`)).toEqual(['teams.create {"retry":false}']);
    });
  },
);
