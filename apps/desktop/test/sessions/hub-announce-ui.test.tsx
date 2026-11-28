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
  en: { field: "Filter sessions", noMatch: "No session matches the filters" },
  "pt-BR": { field: "Filtrar sessões", noMatch: "Nenhuma sessão corresponde aos filtros" },
} as const;

/** What the page's live regions say, as text: a failed check never prints a DOM node. */
const announced = () =>
  screen
    .queryAllByRole("status")
    .map((el) => el.textContent ?? "")
    .join("|");

describe("a filter that leaves no session is announced (#4573)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: typing a text that matches nothing puts the sentence in a live region, and clearing it empties it`, async () => {
      const words = WORDS[lang];
      const { view, stateWith } = hubOver(lang, {
        externals: { "h1/a1": external("a1", "/work/api") },
      });
      render(view(stateWith({})));
      expect(await settleMaybe(() => screen.queryByLabelText(words.field) !== null)).toBe(true);
      expect(announced().includes(words.noMatch)).toBe(false);

      const field = screen.getByLabelText(words.field);
      await act(async () => {
        fireEvent.change(field, { target: { value: "zzz-nothing" } });
      });
      expect(await settleMaybe(() => announced().includes(words.noMatch))).toBe(true);

      await act(async () => {
        fireEvent.change(field, { target: { value: "" } });
      });
      expect(await settleMaybe(() => !announced().includes(words.noMatch))).toBe(true);
    });
  }
});
