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

const WORDS = {
  en: {
    empty: "No teams yet",
    menu: "Actions for login",
    delete: "Delete team",
    deleted: "Team login deleted",
  },
  "pt-BR": {
    empty: "Nenhum time ainda",
    menu: "Ações de login",
    delete: "Excluir time",
    deleted: "Time login excluído",
  },
};

/**
 * #5450: the page's empty text and its delete note mounted already filled. The page keeps one
 * `output` that is in it empty and fills it. `teams` is what the host lists, a closed team or none.
 */
async function openPage(language: "en" | "pt-BR", withTeam: boolean, held?: Promise<void>) {
  let teams = withTeam
    ? [
        {
          id: "t1",
          name: "login",
          projectId: "p1",
          state: "closed",
          goal: "ship it",
          members: [],
        },
      ]
    : [];
  const host = await fakeHostStore(
    {
      "teams.list": async () => {
        await held;
        return { teams };
      },
      "teams.delete": () => {
        const gone = teams;
        teams = [];
        return gone[0];
      },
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
  return WORDS[language];
}

const status = () => document.querySelector("[data-slot='teams-status']");
const said = () => status()?.textContent ?? null;
const empty = () => document.querySelector("[data-slot='teams-empty']");

describe.each(["en", "pt-BR"] as const)("teams page status line (%s)", (language) => {
  test("an empty output is in the page before the host answers", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openPage(language, false, held);
    const before = [status()?.tagName, said(), empty()?.tagName, empty()?.textContent];
    await act(async () => {
      release();
    });
    expect(before).toEqual(["OUTPUT", "", "OUTPUT", ""]);
  });

  test("a host with no team says so in that output", async () => {
    const words = await openPage(language, false);
    await settleMaybe(() => empty()?.textContent?.includes(words.empty) === true, 3000);
    expect(empty()?.textContent?.includes(words.empty)).toBe(true);
  });

  test("a deleted team's note is said by that output", async () => {
    const words = await openPage(language, true);
    await settleMaybe(() => screen.queryByRole("button", { name: words.menu }) !== null, 3000);
    await act(async () => {
      fireEvent.pointerDown(screen.getByRole("button", { name: words.menu }), {
        button: 0,
        ctrlKey: false,
        pointerType: "mouse",
      });
    });
    await settleMaybe(() => screen.queryByRole("menuitem", { name: words.delete }) !== null, 3000);
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: words.delete }));
    });
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: words.delete }),
      );
    });
    await settleMaybe(() => said() === words.deleted, 3000);
    expect(said()).toBe(words.deleted);
  });
});
