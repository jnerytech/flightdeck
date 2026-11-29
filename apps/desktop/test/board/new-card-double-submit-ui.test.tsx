import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { en } from "../../src/i18n/en.ts";
import { ptBR } from "../../src/i18n/pt-BR.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { BoardView } = await import("../../src/features/board/board-view.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const project = { id: "p1", name: "api", path: "/p1", projectKey: "git:acme/api" };

/** An empty board open on its project, whose host keeps each `card.create` pending until released. */
async function openBoard(language: "en" | "pt-BR") {
  const releases: Array<() => void> = [];
  const host = await fakeHostStore(
    {
      "board.get": () => ({ project, cards: [] }),
      "card.create": () => new Promise((resolve) => releases.push(() => resolve(null))),
    },
    { hostId: "h1", language, fallback: {} },
  );
  host.store.i18n.start();
  render(
    <BoardView
      store={host.store}
      hostId="h1"
      projectId="p1"
      onOpenCard={() => {}}
      onOpenSettings={() => {}}
    />,
  );
  const words = language === "en" ? en : ptBR;
  await settle(() => screen.queryByText(words.states.emptyCards) !== null, 3000, "the empty board");
  return { host, releases, words };
}

describe("new-card-double-submit: one card per Create, however the form is submitted", () => {
  for (const language of ["en", "pt-BR"] as const) {
    test(`${language}: Enter twice while the host is still answering asks for one card`, async () => {
      const { host, releases, words } = await openBoard(language);
      await act(async () => {
        fireEvent.click(
          screen.queryByRole("button", { name: words.kanban.newCard }) as HTMLElement,
        );
      });
      await act(async () => {
        fireEvent.change(screen.queryByLabelText(words.kanban.titleLabel) as HTMLElement, {
          target: { value: "Ship the cart" },
        });
      });
      const form = (screen.queryByLabelText(words.kanban.titleLabel) as HTMLElement).closest(
        "form",
      ) as HTMLElement;
      await act(async () => {
        fireEvent.submit(form);
        fireEvent.submit(form);
      });
      const asked = host.calls.filter((call) => call.type === "card.create").length;
      for (const release of releases) release();
      expect(asked).toBe(1);
    });

    test(`${language}: after the host answered, Create asks again`, async () => {
      const { host, releases, words } = await openBoard(language);
      await act(async () => {
        fireEvent.click(
          screen.queryByRole("button", { name: words.kanban.newCard }) as HTMLElement,
        );
      });
      await act(async () => {
        fireEvent.change(screen.queryByLabelText(words.kanban.titleLabel) as HTMLElement, {
          target: { value: "Ship the cart" },
        });
      });
      const form = (screen.queryByLabelText(words.kanban.titleLabel) as HTMLElement).closest(
        "form",
      ) as HTMLElement;
      await act(async () => {
        fireEvent.submit(form);
      });
      await act(async () => {
        for (const release of releases) release();
      });
      await act(async () => {
        fireEvent.submit(form);
      });
      const asked = host.calls.filter((call) => call.type === "card.create").length;
      for (const release of releases) release();
      expect(asked).toBe(2);
    });
  }
});
