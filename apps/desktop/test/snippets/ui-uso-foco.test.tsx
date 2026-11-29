import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe, uiIdle } from "../wait.ts";
import { snippetsHost } from "./ui-setup.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

setDefaultTimeout(30_000);

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const WORDS = {
  en: {
    search: "Global search",
    field: "Search the history",
    paste: "Paste into the terminal",
    pasteRun: "Paste and run",
  },
  "pt-BR": {
    search: "Busca global",
    field: "Buscar no histórico",
    paste: "Colar no terminal",
    pasteRun: "Colar e rodar",
  },
};

describe.each(["en", "pt-BR"] as const)("snippets-uso: focus after a paste (%s)", (language) => {
  test.each(["paste", "pasteRun"] as const)(
    "%s puts the focus back in the terminal",
    async (which) => {
      const w = WORDS[language];
      const store = new AppStore(memoryPlatform(false, language).platform, {
        baseDelayMs: 60_000,
      });
      cleanups.push(() => store.dispose());
      const h = await snippetsHost(cleanups, store);
      await h.save({ name: "testes", type: "command", run: "bun test" });
      render(<App store={store} />);
      await settle(
        () => store.getState().hosts[0]?.hostInfo?.features?.includes("snippets") === true,
      );
      const { terminalId } = await store.terminals.host(h.hostId).open(h.d.project, 80, 24);
      await act(async () => {
        store.router.push({ name: "terminal", host: h.hostId, terminalId });
      });
      await uiIdle();
      await act(async () => {
        fireEvent.keyDown(window, { key: "k", ctrlKey: true });
      });
      await settle(() => screen.queryByRole("dialog", { name: w.search }) !== null);
      await act(async () => {
        fireEvent.change(screen.queryByLabelText(w.field) as HTMLElement, {
          target: { value: "testes" },
        });
      });
      await settle(() => screen.queryByRole("option", { name: "Snippet: testes" }) !== null);
      await act(async () => {
        fireEvent.click(screen.queryByRole("option", { name: "Snippet: testes" }) as HTMLElement);
      });
      await uiIdle();
      const button = screen.queryByRole("button", { name: w[which] }) as HTMLElement;
      expect(button).not.toBeNull();
      button.focus();
      await act(async () => {
        fireEvent.click(button);
      });
      const inTerminal = () =>
        document.querySelector("[data-terminal-area]")?.contains(document.activeElement) === true;
      await settleMaybe(() => screen.queryByRole("dialog") === null && inTerminal(), 1500);
      expect(inTerminal(), `the focus is on ${document.activeElement?.tagName}`).toBe(true);
    },
  );
});
