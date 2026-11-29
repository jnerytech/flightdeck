import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { external, hubOver } = await import("./hub-fixture.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: {
    field: "Filter sessions",
    clear: "Clear filters",
    archived: "Show archived",
    more: /^Show \d+ more/,
  },
  "pt-BR": {
    field: "Filtrar sessões",
    clear: "Limpar filtros",
    archived: "Mostrar arquivadas",
    more: /^Mostrar mais \d+/,
  },
} as const;

/** What holds the focus, as text: a failed check never prints a DOM node. */
const holder = () => {
  const a = document.activeElement;
  return a
    ? `${a.tagName}${a.getAttribute("data-slot") ? ` [${a.getAttribute("data-slot")}]` : ""}`
    : "none";
};
const title = () => document.activeElement?.getAttribute("data-slot") === "page-title";
describe("an empty-state button that fills the list leaves the focus on the page title (#5038)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];
    test(`${lang}: Clear filters`, async () => {
      const { view, stateWith } = hubOver(lang, {
        externals: { "h1/a1": external("a1", "/work/api") },
      });
      render(view(stateWith({})));
      const field =
        (await settleMaybe(() => screen.queryByLabelText(w.field) !== null)) &&
        screen.getByLabelText(w.field);
      await act(async () => {
        fireEvent.change(field as HTMLElement, { target: { value: "zzz-nothing" } });
      });
      expect(
        await settleMaybe(() => screen.queryByRole("button", { name: w.clear }) !== null),
      ).toBe(true);
      const button = screen.getByRole("button", { name: w.clear });
      button.focus();
      await act(async () => {
        fireEvent.click(button);
      });
      await settleMaybe(() => screen.queryByRole("button", { name: w.clear }) === null);
      await settleMaybe(title, 1000);
      expect(title(), `the focus is on ${holder()}`).toBe(true);
    });
    test(`${lang}: Show archived`, async () => {
      const { view, stateWith } = hubOver(lang, {
        externals: { "h1/a1": external("a1", "/work/api") },
        meta: { "h1/a1": { name: null, pinned: false, archived: true } },
      });
      render(view(stateWith({})));
      expect(
        await settleMaybe(() => screen.queryByRole("button", { name: w.archived }) !== null),
      ).toBe(true);
      const button = screen.getByRole("button", { name: w.archived });
      button.focus();
      await act(async () => {
        fireEvent.click(button);
      });
      await settleMaybe(() => screen.queryByRole("button", { name: w.archived }) === null);
      await settleMaybe(title, 1000);
      expect(title(), `the focus is on ${holder()}`).toBe(true);
    });
  }
});
