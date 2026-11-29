import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { unfoldAll } from "../unfold.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { external, hubOver } = await import("./hub-fixture.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const MORE = { en: /^Show \d+ more/, "pt-BR": /^Mostrar mais \d+/ } as const;

/** What holds the focus, as text: a failed check never prints a DOM node. */
const holder = () => {
  const a = document.activeElement;
  return a
    ? `${a.tagName}${a.getAttribute("data-slot") ? ` [${a.getAttribute("data-slot")}]` : ""}`
    : "none";
};

/** A hub with `n` sessions in 5 projects, groups open, and the Show more button focused and pressed. */
async function pressMore(lang: "en" | "pt-BR", n: number) {
  const more = MORE[lang];
  const { view, stateWith } = hubOver(lang, {
    externals: Object.fromEntries(
      Array.from({ length: n }, (_, i) => [`h1/a${i}`, external(`a${i}`, `/work/p${i % 5}`)]),
    ),
  });
  render(view(stateWith({})));
  await unfoldAll(act);
  expect(await settleMaybe(() => screen.queryByRole("button", { name: more }) !== null)).toBe(true);
  const button = screen.getByRole("button", { name: more });
  button.focus();
  await act(async () => {
    fireEvent.click(button);
  });
  return { more, button };
}

describe("Show more keeps the keyboard focus on a live control (#5039)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the press that reveals the last sessions puts the focus on the page title`, async () => {
      const { more } = await pressMore(lang, 230);
      await settleMaybe(() => screen.queryByRole("button", { name: more }) === null);
      await settleMaybe(
        () => document.activeElement?.getAttribute("data-slot") === "page-title",
        1000,
      );
      expect(document.activeElement?.getAttribute("data-slot") === "page-title", holder()).toBe(
        true,
      );
    });

    test(`${lang}: while more sessions remain the button keeps the focus`, async () => {
      const { more, button } = await pressMore(lang, 430);
      expect(await settleMaybe(() => screen.queryByRole("button", { name: more }) !== null)).toBe(
        true,
      );
      expect(document.activeElement === button, holder()).toBe(true);
    });
  }
});
