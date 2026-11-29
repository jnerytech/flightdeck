import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TeamsPage } = await import("../../src/features/teams/page.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issue #4786: Try again removes the button that was pressed, and the read ends with the list or with a
// new error. The keyboard focus fell to the page body; it goes to the first button of the page body.
const WORDS = {
  en: { retry: "Try again", first: "Create the first team" },
  "pt-BR": { retry: "Tentar de novo", first: "Criar o primeiro time" },
} as const;

/** The teams page whose `teams.list` answers as `answers` says, in order: a failure, then an empty list. */
async function openTeams(language: "en" | "pt-BR", answers: Array<"fail" | "empty">) {
  const queue = [...answers];
  let lists = 0;
  const host = await fakeHostStore(
    {
      "teams.list": () => {
        lists += 1;
        if (queue.shift() === "fail") throw new RequestError("internal", "host is down");
        return { teams: [] };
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
  return { lists: () => lists, words: WORDS[language] };
}

const has = (name: string) => screen.queryByRole("button", { name }) !== null;
/** Whether the keyboard focus is on the button named `name`. */
const focusOn = (name: string) => document.activeElement?.textContent === name;

async function pressRetry(name: string) {
  await settleMaybe(() => has(name), 3000);
  const retry = screen.getByRole("button", { name });
  retry.focus();
  await act(async () => {
    fireEvent.click(retry);
  });
}

describe.each(["en", "pt-BR"] as const)("teams page: focus after Try again (%s)", (language) => {
  test("when the list arrives, the focus is on the first button of the page", async () => {
    const page = await openTeams(language, ["fail", "empty"]);
    await pressRetry(page.words.retry);
    await settleMaybe(() => page.lists() === 2 && has(page.words.first), 3000);
    expect({ listed: has(page.words.first), onFirst: focusOn(page.words.first) }).toEqual({
      listed: true,
      onFirst: true,
    });
  });

  test("when the read fails again, the focus is on the new Try again", async () => {
    const page = await openTeams(language, ["fail", "fail"]);
    await pressRetry(page.words.retry);
    await settleMaybe(() => page.lists() === 2 && has(page.words.retry), 3000);
    expect({ again: has(page.words.retry), onRetry: focusOn(page.words.retry) }).toEqual({
      again: true,
      onRetry: true,
    });
  });
});
