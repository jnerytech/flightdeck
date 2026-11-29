import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { unfoldAll } from "../unfold.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { external, hubOver } = await import("./hub-fixture.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: { actions: /^Actions of /, rename: "Rename", field: /^Name of / },
  "pt-BR": { actions: /^Ações de /, rename: "Renomear", field: /^Nome de / },
} as const;

/** What holds the focus, as text: a failed check never prints a DOM node. */
const holder = () => {
  const a = document.activeElement;
  return a
    ? `${a.tagName}${a.getAttribute("aria-label") ? ` "${a.getAttribute("aria-label")}"` : ""}`
    : "none";
};

/** A hub whose host refuses every meta write; Rename is open on the one session and "Mine" is typed in. */
async function refusedRename(lang: "en" | "pt-BR", answer: "refuse" | "accept") {
  const w = WORDS[lang];
  const { store, view, stateWith } = hubOver(lang, {
    externals: { "h1/a1": external("a1", "/work/api") },
  });
  store.hostCommand = (async (_host: string, type: string, payload: { claudeSessionId: string }) =>
    type === "session.meta.set" && answer === "accept"
      ? { claudeSessionId: payload.claudeSessionId, name: "Mine", pinned: false, archived: false }
      : null) as never;
  render(<TContext.Provider value={store.i18n.t}>{view(stateWith({}))}</TContext.Provider>);
  await unfoldAll(act);
  expect(
    await settleMaybe(() => screen.queryAllByRole("button", { name: w.actions }).length === 1),
  ).toBe(true);
  await act(async () => {
    fireEvent.pointerDown(screen.getAllByRole("button", { name: w.actions })[0] as HTMLElement, {
      button: 0,
      ctrlKey: false,
      pointerType: "mouse",
    });
  });
  const item = screen.queryByRole("menuitem", { name: w.rename });
  expect(item).not.toBeNull();
  await act(async () => {
    fireEvent.click(item as HTMLElement);
  });
  expect(
    await settleMaybe(() => screen.queryByRole("textbox", { name: w.field }) !== null, 3000),
  ).toBe(true);
  const input = screen.getByRole("textbox", { name: w.field }) as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { value: "Mine" } });
  });
  await act(async () => {
    fireEvent.submit(input.closest("form") as HTMLFormElement);
  });
  return w;
}

describe("a rename the host refuses keeps the form and the typed name (#5045)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: refused, the form stays open with the name typed`, async () => {
      const w = await refusedRename(lang, "refuse");
      await settleMaybe(() => screen.queryByRole("textbox", { name: w.field }) === null, 1000);
      const input = screen.queryByRole("textbox", { name: w.field }) as HTMLInputElement | null;
      expect(
        input !== null && input.value === "Mine",
        `field ${input === null ? "gone" : input.value}, focus on ${holder()}`,
      ).toBe(true);
    });

    test(`${lang}: accepted, the form closes and the focus returns to the row's actions button`, async () => {
      const w = await refusedRename(lang, "accept");
      expect(
        await settleMaybe(() => screen.queryByRole("textbox", { name: w.field }) === null),
      ).toBe(true);
      expect(
        document.activeElement
          ?.getAttribute("aria-label")
          ?.startsWith(lang === "en" ? "Actions of " : "Ações de "),
        holder(),
      ).toBe(true);
    });
  }
});
