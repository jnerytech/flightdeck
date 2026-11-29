import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { en } from "../../src/i18n/en.ts";
import { ptBR } from "../../src/i18n/pt-BR.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

setDefaultTimeout(40_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});
const settle = waiter(10_000);

/** A card opened by its route, in `lang`. */
async function openCard(lang: "en" | "pt-BR") {
  const d = makeDaemon(cleanups, {});
  const repo = join(d.root, "shop");
  mkdirSync(repo, { recursive: true });
  await Bun.spawn(["git", "init", "-q", repo]).exited;
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 60_000 });
  cleanups.push(() => store.dispose());
  render(<App store={store} />);
  await act(async () => {
    await store.roster.add({ name: "alfa", url: d.listen().url, token: TOKEN });
  });
  await settle(() => store.getState().hosts[0]?.status === "online");
  const hostId = store.getState().hosts[0]?.id ?? "";
  const project = await store.hostCommand(hostId, "project.add", { path: repo });
  const card = d.board.createCard(project?.id ?? "", {
    title: "Fix the total",
    description: "Sum the items and add the tax.",
  });
  await act(async () => {
    store.router.push({
      name: "card",
      host: hostId,
      projectId: project?.id ?? "",
      cardId: card.id,
    });
  });
  return { d, store, card };
}

/** Lets the save's answer reach the field: a few rounds of microtasks inside `act`, no timer. */
async function flush() {
  for (let round = 0; round < 20; round++) await act(async () => {});
}

const field = (label: string) =>
  screen.queryByLabelText(label) as HTMLInputElement | HTMLTextAreaElement | null;
const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;

for (const [lang, t] of [
  ["en", en],
  ["pt-BR", ptBR],
] as const) {
  describe(`card-fields-focus (${lang}): Save gives the keyboard back to the field (#4694)`, () => {
    // Save goes off while it runs and again once the card has the text; a disabled button cannot keep
    // the focus, so the keyboard fell to the page. The field the person was editing takes it.
    test("after Save description the description field has the focus", async () => {
      const { d, card } = await openCard(lang);
      await settle(() => button(t.cardUi.saveDescription) !== null);
      await act(async () => {
        fireEvent.change(field(t.cardUi.description) as HTMLTextAreaElement, {
          target: { value: "Sum the items, add the tax and round." },
        });
      });
      const save = button(t.cardUi.saveDescription) as HTMLButtonElement;
      await act(async () => {
        save.focus();
        fireEvent.click(save);
      });
      await settle(
        () => d.board.getCard(card.id).description === "Sum the items, add the tax and round.",
      );
      await settle(() => button(t.cardUi.saveDescription)?.disabled === true);
      await flush();
      expect(document.activeElement === field(t.cardUi.description)).toBe(true); // NOSONAR: a boolean keeps a DOM node out of the failure diff
    });

    test("after Save title the title field has the focus", async () => {
      const { d, card } = await openCard(lang);
      await settle(() => button(t.cardUi.saveTitle) !== null);
      await act(async () => {
        fireEvent.change(field(t.cardUi.title) as HTMLInputElement, {
          target: { value: "Fix the grand total" },
        });
      });
      const save = button(t.cardUi.saveTitle) as HTMLButtonElement;
      await act(async () => {
        save.focus();
        fireEvent.click(save);
      });
      await settle(() => d.board.getCard(card.id).title === "Fix the grand total");
      await settle(() => button(t.cardUi.saveTitle)?.disabled === true);
      await flush();
      expect(document.activeElement === field(t.cardUi.title)).toBe(true); // NOSONAR: a boolean keeps a DOM node out of the failure diff
    });

    test("a person who moved on while the save ran keeps the focus where it went", async () => {
      const { d, card } = await openCard(lang);
      await settle(() => button(t.cardUi.saveDescription) !== null);
      await act(async () => {
        fireEvent.change(field(t.cardUi.description) as HTMLTextAreaElement, {
          target: { value: "Sum the items, add the tax and round." },
        });
      });
      const save = button(t.cardUi.saveDescription) as HTMLButtonElement;
      await act(async () => {
        save.focus();
        fireEvent.click(save);
        (field(t.cardUi.title) as HTMLInputElement).focus();
      });
      await settle(
        () => d.board.getCard(card.id).description === "Sum the items, add the tax and round.",
      );
      await settle(() => button(t.cardUi.saveDescription)?.disabled === true);
      await flush();
      expect(document.activeElement === field(t.cardUi.title)).toBe(true); // NOSONAR: a boolean keeps a DOM node out of the failure diff
    });
  });
}
