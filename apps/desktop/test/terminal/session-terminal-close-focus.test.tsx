import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { AppStore } from "../../src/lib/app-store.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN, waitFor } from "../fixtures.ts";
import { settle } from "../wait.ts";
import { fakeXterm } from "./fakes.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { SessionTabs } = await import("../../src/features/sessions/session-tabs.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const WORDS = {
  en: { conversation: "Conversation", close: "Close terminal", detach: "Detach" },
  "pt-BR": { conversation: "Conversa", close: "Fechar terminal", detach: "Desanexar" },
} as const;

/** A session page whose Terminal view shows a shell the host already holds. */
async function setup(language: keyof typeof WORDS, refuse = false) {
  const d = makeDaemon(cleanups, { terminals: true });
  const store = new AppStore(memoryPlatform(false, language).platform, {
    baseDelayMs: 10,
    maxDelayMs: 20,
  });
  cleanups.push(() => store.dispose());
  store.i18n.setLang(language);
  const hostId = await store.roster.add({ name: "pc", url: d.listen().url, token: TOKEN });
  await waitFor(() => store.getState().hosts.find((h) => h.id === hostId)?.status === "online");
  const { terminalId } = await store.terminals.host(hostId).open(d.project, 80, 24);
  const real = store.hostCommand.bind(store);
  store.hostCommand = ((host: string, type: string, ...rest: unknown[]) =>
    type === "terminal.openSession"
      ? Promise.resolve(refuse ? null : { terminalId })
      : (real as (...args: unknown[]) => unknown)(host, type, ...rest)) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <SessionTabs
        store={store}
        hostId={hostId}
        claudeSessionId="claude-1"
        enabled={false}
        viewKey="pc/s1"
        terminal={{ session: "s1" }}
        terminalDeps={fakeXterm().deps}
      >
        <textarea aria-label="box" />
      </SessionTabs>
    </TContext.Provider>,
  );
  return WORDS[language];
}

const click = async (target: HTMLElement | null) => {
  expect(target).not.toBeNull();
  await act(async () => {
    if (target) fireEvent.click(target);
  });
};

describe.each(["en", "pt-BR"] as const)(
  "session-terminal-close-focus: closing the shell of a session's Terminal view (%s)",
  (language) => {
    test("the Conversation tab takes the focus the closed view held", async () => {
      const words = await setup(language);
      await click(screen.queryByRole("tab", { name: "Terminal" }));
      await settle(() => screen.queryByRole("button", { name: words.close }) !== null);
      await click(screen.queryByRole("button", { name: words.close }));
      await click(screen.queryByRole("button", { name: words.detach }));
      await settle(() => screen.queryByRole("button", { name: words.close }) === null);
      const conversation = screen.queryByRole("tab", { name: words.conversation });
      expect(conversation !== null && document.activeElement === conversation).toBe(true);
    });

    test("a refused open leaves the focus on the Terminal tab that was pressed", async () => {
      await setup(language, true);
      const pressed = screen.queryByRole("tab", { name: "Terminal" });
      await act(async () => pressed?.focus());
      await click(pressed);
      await settle(
        () => document.activeElement === pressed && screen.queryByRole("status") === null,
      );
      expect(pressed !== null && document.activeElement === pressed).toBe(true);
    });
  },
);
