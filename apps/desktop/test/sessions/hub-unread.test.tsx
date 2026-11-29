import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { en } from "../../src/i18n/en.ts";
import { ptBR } from "../../src/i18n/pt-BR.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { hubOver } = await import("./hub-fixture.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

describe("a host whose session lists were refused is not shown as empty (#5062)", () => {
  for (const [lang, t] of [
    ["en", en],
    ["pt-BR", ptBR],
  ] as const) {
    test(`${lang}: the page says the sessions could not be read, offers Try again, and no empty state`, async () => {
      const { store, view, stateWith } = hubOver(lang);
      let asked = 0;
      store.sessionLists.refresh = (async () => {
        asked++;
      }) as never;
      const state = stateWith({ hub: {}, hubFailed: { h1: true } });
      render(<TContext.Provider value={store.i18n.t}>{view(state)}</TContext.Provider>);
      const message = t.hub.unread.replace("{hosts}", "alfa");
      expect(await settleMaybe(() => screen.queryByText(message) !== null)).toBe(true);
      expect(screen.queryByText(t.hub.noSessions) === null).toBe(true);
      expect(screen.queryByRole("status", { name: t.hub.loading }) === null).toBe(true);
      const retry = screen.queryByRole("button", { name: t.hub.retry });
      expect(retry).not.toBeNull();
      // The page reads on its own too: only the press is counted.
      const before = asked;
      await act(async () => {
        fireEvent.click(retry as HTMLElement);
      });
      expect(await settleMaybe(() => asked === before + 1)).toBe(true);
    });
  }

  for (const [lang, t] of [
    ["en", en],
    ["pt-BR", ptBR],
  ] as const) {
    test(`${lang}: when Try again brings the lists, the notice goes and the focus moves to the page title`, async () => {
      const { store, view, stateWith } = hubOver(lang);
      store.sessionLists.refresh = (async () => {}) as never;
      const wrap = (state: ReturnType<typeof stateWith>) => (
        <TContext.Provider value={store.i18n.t}>{view(state)}</TContext.Provider>
      );
      const { rerender } = render(wrap(stateWith({ hub: {}, hubFailed: { h1: true } })));
      const retry = (await settleMaybe(
        () => screen.queryByRole("button", { name: t.hub.retry }) !== null,
      ))
        ? (screen.queryByRole("button", { name: t.hub.retry }) as HTMLElement)
        : null;
      expect(retry).not.toBeNull();
      await act(async () => {
        retry?.focus();
        fireEvent.click(retry as HTMLElement);
      });
      await act(async () => {
        rerender(wrap(stateWith({ hubFailed: {} })));
      });
      expect(screen.queryByRole("button", { name: t.hub.retry }) === null).toBe(true);
      const onTitle = await settleMaybe(
        () => document.activeElement?.getAttribute("data-slot") === "page-title",
      );
      expect(onTitle, `the focus is on ${document.activeElement?.tagName}`).toBe(true);
    });
  }
});
