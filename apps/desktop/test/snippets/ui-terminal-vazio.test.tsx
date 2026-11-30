import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { AppStore } from "../../src/lib/app-store.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, waitFor } from "../fixtures.ts";
import { fakeXterm } from "../terminal/fakes.ts";
import { settleMaybe } from "../wait.ts";
import { snippetsHost } from "./ui-setup.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TerminalPage } = await import("../../src/features/terminal/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const WORDS = {
  en: {
    live: "Live",
    empty: "No command snippet yet. Create one on the Snippets screen.",
    failed: "Could not read this host's snippets.",
  },
  "pt-BR": {
    live: "Ao vivo",
    empty: "Nenhum snippet de comando ainda. Crie um na tela Snippets.",
    failed: "Não foi possível ler os snippets deste host.",
  },
};

/** What a host that refuses the list answers to a read (the picker reads quietly: no banner). */
const REFUSED = { ok: false, code: "bad_thing", message: "No room left" } as const;

/** A terminal tab of a host with no snippet at all; `answer` replaces the host's reply to the list. */
async function open(language: "en" | "pt-BR", answer?: () => unknown, global = false) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 60_000 });
  cleanups.push(() => store.dispose());
  store.i18n.start();
  const h = await snippetsHost(cleanups, store);
  if (global) store.snippets.global.save({ name: "eco", type: "command", run: "echo oi" });
  const { terminalId } = await store.terminals.host(h.hostId).open(h.d.project, 80, 24);
  const x = fakeXterm();
  render(
    <TContext.Provider value={store.i18n.t}>
      <TerminalPage
        store={store}
        hostId={h.hostId}
        terminalId={terminalId}
        deps={x.deps}
        onClosed={() => {}}
      />
    </TContext.Provider>,
  );
  await waitFor(() => screen.queryByText(WORDS[language].live) !== null);
  if (answer) store.hostRequest = (async () => answer()) as never;
  await act(async () => {
    x.chord(" ");
  });
}

describe.each(["en", "pt-BR"] as const)(
  "snippets-uso: the terminal's picker, nothing to pick (%s)",
  (language) => {
    test("no command snippet: it says so and where to create one", async () => {
      await open(language);
      const w = WORDS[language];
      await settleMaybe(() => screen.queryByText(w.empty) !== null, 1500);
      expect(screen.queryByText(w.empty)).not.toBeNull();
      expect(screen.queryByText(w.failed) === null).toBe(true); // NOSONAR: toBeNull would print the DOM node on failure
    });

    test("the host does not answer the list: it says it could not read the snippets", async () => {
      await open(language, () => REFUSED);
      const w = WORDS[language];
      await settleMaybe(() => screen.queryByText(w.failed) !== null, 1500);
      expect(screen.queryByText(w.failed)).not.toBeNull();
      expect(screen.queryByText(w.empty) === null).toBe(true); // NOSONAR: toBeNull would print the DOM node on failure
    });

    test("the host's list is refused with the app's own snippets there: they are offered and the failure is said", async () => {
      await open(language, () => REFUSED, true);
      const w = WORDS[language];
      await settleMaybe(() => screen.queryByText(w.failed) !== null, 1500);
      expect(screen.queryByText(w.failed)).not.toBeNull();
      expect(screen.queryByRole("option", { name: "eco" })).not.toBeNull();
    });

    test("the host's list fails with an error: it says it could not read the snippets too", async () => {
      await open(language, () => ({ ok: false, code: "host_offline", message: "link down" }));
      const w = WORDS[language];
      await settleMaybe(() => screen.queryByText(w.failed) !== null, 1500);
      expect(screen.queryByText(w.failed)).not.toBeNull();
    });
  },
);
