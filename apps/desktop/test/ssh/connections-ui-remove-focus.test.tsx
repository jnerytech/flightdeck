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

const WORDS = {
  en: {
    nav: "SSH",
    removeFor: (name: string) => `Remove ${name}`,
    editFor: (name: string) => `Edit ${name}`,
    confirm: "Remove",
    newTarget: "New destination",
  },
  "pt-BR": {
    nav: "SSH",
    removeFor: (name: string) => `Remover ${name}`,
    editFor: (name: string) => `Editar ${name}`,
    confirm: "Remover",
    newTarget: "Novo destino",
  },
} as const;

/** The app on the SSH screen of a daemon that keeps three destinations: vps, lab and web. */
async function open(lang: keyof typeof WORDS) {
  const d = sshDaemon(cleanups, {
    targets: [
      sshTarget({ id: "t1", name: "vps" }),
      sshTarget({ id: "t2", name: "lab" }),
      sshTarget({ id: "t3", name: "web" }),
    ],
  });
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 60_000 });
  cleanups.push(() => store.dispose());
  await store.roster.add({ name: "pc", url: d.url, token: TOKEN });
  render(<App store={store} />);
  const words = WORDS[lang];
  await settle(() => screen.queryByRole("button", { name: words.nav }) !== null);
  await act(async () => {
    fireEvent.click(screen.queryByRole("button", { name: words.nav }) as HTMLElement);
  });
  await settle(() => d.commands.some((c) => c.type === "ssh.list"));
  await uiIdle();
  return { d, words };
}

const click = async (name: string) => {
  const button = screen.queryByRole("button", { name });
  expect(button).not.toBeNull();
  await act(async () => {
    // A click in a real window focuses the button first; fireEvent does not.
    (button as HTMLElement).focus();
    fireEvent.click(button as HTMLElement);
  });
  await uiIdle();
};

/** The accessible name of the control that has the focus, or "" when it is the page body. */
const focused = () => document.activeElement?.getAttribute("aria-label") ?? "";

for (const lang of ["en", "pt-BR"] as const) {
  describe(`Settings > SSH destinations: the focus after Remove (${lang})`, () => {
    test("a removed destination hands the focus to the Edit of the one that took its place (#4719)", async () => {
      const { words } = await open(lang);
      await click(words.removeFor("lab"));
      await click(words.confirm);
      await settleMaybe(() => screen.queryByLabelText(words.editFor("lab")) === null);
      expect(await settleMaybe(() => focused() === words.editFor("web"))).toBe(true);
    });

    test("removing the last destination of the list hands the focus to the new-destination button", async () => {
      const { words } = await open(lang);
      await click(words.removeFor("web"));
      await click(words.confirm);
      await settleMaybe(() => screen.queryByLabelText(words.editFor("web")) === null);
      expect(await settleMaybe(() => document.activeElement?.textContent === words.newTarget)).toBe(
        true,
      );
    });
  });
}
