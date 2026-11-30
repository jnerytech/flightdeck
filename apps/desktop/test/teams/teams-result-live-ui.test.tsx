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
    field: "Message to everyone",
    send: "Send to everyone",
    sent: "2 delivered, 0 refused",
    pause: "Pause login",
    paused: "Team login paused",
  },
  "pt-BR": {
    field: "Mensagem para todos",
    send: "Mandar a todos",
    sent: "2 entregues, 0 recusadas",
    pause: "Pausar login",
    paused: "Time login pausado",
  },
};

/**
 * #5449: a card's result line mounted already filled, so a screen reader may not say it. The card
 * keeps one empty `output` and fills it. `gates` hold the answers of `teams.message`, one each.
 */
async function openTeam(language: "en" | "pt-BR", gates: Array<Promise<void>> = []) {
  let sent = 0;
  const host = await fakeHostStore(
    {
      "teams.list": () => ({
        teams: [
          {
            id: "t1",
            name: "login",
            projectId: "p1",
            state: "active",
            goal: "ship it",
            members: [],
          },
        ],
      }),
      "teams.pause": () => ({
        id: "t1",
        name: "login",
        projectId: "p1",
        state: "paused",
        goal: "ship it",
        members: [],
      }),
      "teams.message": async () => {
        const gate = gates[sent];
        sent += 1;
        if (gate) await gate;
        return { delivered: 2, refused: 0 };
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
  const words = WORDS[language];
  await settleMaybe(() => screen.queryByLabelText(words.field) !== null, 3000);
  return { words, field: screen.getByLabelText(words.field) as HTMLInputElement };
}

const result = () => document.querySelector("[data-slot='team-result']");
const said = () => result()?.textContent ?? null;

async function sendText(field: HTMLInputElement, send: string) {
  await act(async () => {
    fireEvent.change(field, { target: { value: "stand up" } });
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: send }));
  });
}

describe.each(["en", "pt-BR"] as const)("team card result line (%s)", (language) => {
  test("an empty output is in the card before any action", async () => {
    await openTeam(language);
    expect([result()?.tagName, said()]).toEqual(["OUTPUT", ""]);
  });

  test("Pause fills that output with its result, and the line is said once", async () => {
    const { words } = await openTeam(language);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: words.pause }));
    });
    await settleMaybe(() => said() === words.paused, 3000);
    expect([said(), document.querySelectorAll("[role='status']").length]).toEqual([
      words.paused,
      0,
    ]);
  });

  test("a second Send with the same counts empties the output while the host answers", async () => {
    let release = () => {};
    const second = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { words, field } = await openTeam(language, [Promise.resolve(), second]);
    await sendText(field, words.send);
    await settleMaybe(() => said() === words.sent, 3000);
    await sendText(field, words.send);
    await settleMaybe(() => said() === "", 3000);
    const during = said();
    await act(async () => {
      release();
    });
    await settleMaybe(() => said() === words.sent, 3000);
    expect([during, said()]).toEqual(["", words.sent]);
  });
});
