import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, TOKEN } from "../fixtures.ts";
import { settleMaybe, uiIdle, waiter } from "../wait.ts";
import { sshDaemon, sshTarget } from "./daemon.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

setDefaultTimeout(20_000);

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const settle = waiter(4000);

// Issue #5220: Try again on a refused `ssh.list` removes the button that was pressed once the host
// answers with the list, and the keyboard focus fell to the page body.
const WORDS = {
  en: { nav: "SSH", list: "Destinations", retry: "Try again", first: "Add the first destination" },
  "pt-BR": {
    nav: "SSH",
    list: "Destinos",
    retry: "Tentar de novo",
    first: "Cadastrar o primeiro destino",
  },
} as const;

/** The screen over a host that refuses `ssh.list` while `refuse` holds it. */
async function openRefused(lang: "en" | "pt-BR", targets: ReturnType<typeof sshTarget>[]) {
  const refuse = ["ssh.list"];
  const d = sshDaemon(cleanups, { targets, refuse });
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 60_000 });
  cleanups.push(() => store.dispose());
  await store.roster.add({ name: "pc", url: d.url, token: TOKEN });
  await settle(() => store.getState().hosts.every((h) => h.status === "online"));
  await settle(() => store.getState().hosts[0]?.hostInfo != null);
  render(<App store={store} />);
  await settle(() => screen.queryByRole("button", { name: WORDS[lang].nav }) !== null);
  await act(async () => {
    fireEvent.click(screen.queryByRole("button", { name: WORDS[lang].nav }) as HTMLElement);
  });
  await settle(() => screen.queryByRole("button", { name: WORDS[lang].retry }) !== null);
  await uiIdle();
  return { d, refuse, words: WORDS[lang] };
}

/** Focuses Try again, as the keyboard does, and presses it. */
async function pressRetry(name: string) {
  const retry = screen.queryByRole("button", { name }) as HTMLElement;
  retry.focus();
  await act(async () => {
    fireEvent.click(retry);
  });
}

for (const lang of ["en", "pt-BR"] as const) {
  describe(`Settings > SSH destinations: the focus after Try again (${lang})`, () => {
    test("when the list arrives the focus is on a button of the list (#5220)", async () => {
      const { refuse, words } = await openRefused(lang, [
        sshTarget({ id: "t1", name: "vps" }),
        sshTarget({ id: "t2", name: "lab" }),
      ]);
      refuse.length = 0;
      await pressRetry(words.retry);
      await settleMaybe(() => screen.queryByRole("list", { name: words.list }) !== null, 3000);
      await settleMaybe(() => document.activeElement instanceof HTMLButtonElement, 3000);
      const list = screen.queryByRole("list", { name: words.list });
      const active = document.activeElement;
      expect({
        shown: list !== null,
        onListButton: active instanceof HTMLButtonElement && list?.contains(active) === true,
      }).toEqual({ shown: true, onListButton: true });
    });

    test("when the host has no destination yet the focus is on the empty state's button (#5220)", async () => {
      const { refuse, words } = await openRefused(lang, []);
      refuse.length = 0;
      await pressRetry(words.retry);
      await settleMaybe(() => screen.queryByRole("button", { name: words.first }) !== null, 3000);
      await settleMaybe(() => document.activeElement?.textContent === words.first, 3000);
      expect(document.activeElement?.textContent === words.first).toBe(true);
    });

    test("when the host refuses again the focus stays on Try again (#5220)", async () => {
      const { words } = await openRefused(lang, [sshTarget({ id: "t1", name: "vps" })]);
      await pressRetry(words.retry);
      await uiIdle();
      expect({
        again: screen.queryByRole("button", { name: words.retry }) !== null,
        onRetry: document.activeElement?.textContent === words.retry,
      }).toEqual({ again: true, onRetry: true });
    });
  });
}
