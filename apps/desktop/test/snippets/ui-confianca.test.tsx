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
    project: "Project",
    trust: "Trust the file",
    search: "Search snippet",
    untrusted: "Not trusted: the file's commands only paste, they do not run.",
    trusted: "Trusted: the file's commands can run.",
  },
  "pt-BR": {
    project: "Projeto",
    trust: "Confiar no arquivo",
    search: "Buscar snippet",
    untrusted: "Não confiável: os comandos do arquivo só colam, sem rodar.",
    trusted: "Confiável: os comandos do arquivo podem rodar.",
  },
};

// Issue #4882: pressing Trust the file removes the button, so the focus has to go to a control that stays.
describe.each(["en", "pt-BR"] as const)("snippets-ui: Trust the file (%s)", (language) => {
  const w = WORDS[language];

  async function openUntrusted() {
    const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 60_000 });
    cleanups.push(() => store.dispose());
    const h = await snippetsHost(cleanups, store);
    h.writeFile('- name: testes\n  type: command\n  run: "bun test"\n');
    render(<App store={store} />);
    await settle(() => screen.queryByRole("button", { name: "Snippets" }) !== null);
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: "Snippets" }) as HTMLElement);
    });
    await uiIdle();
    await act(async () => {
      fireEvent.change(screen.getByLabelText(w.project), { target: { value: h.repo } });
    });
    await settle(() => screen.queryByText(w.untrusted) !== null);
  }

  test("after the file is trusted the focus is on the search field, and the new state is a status", async () => {
    await openUntrusted();
    const trust = screen.queryByRole("button", { name: w.trust }) as HTMLElement;
    expect(trust).not.toBeNull();
    trust.focus();
    await act(async () => {
      fireEvent.click(trust);
    });
    await settle(() => screen.queryByText(w.trusted) !== null);
    const search = () => screen.queryByLabelText(w.search);
    await settleMaybe(() => search() !== null && document.activeElement === search(), 1500);
    expect(
      search() !== null && document.activeElement === search(),
      `the focus is on ${document.activeElement?.tagName}`,
    ).toBe(true);
    expect(screen.queryByText(w.trusted)?.getAttribute("role"), "the state is not a status").toBe(
      "status",
    );
  });
});
