import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe, stays } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { StartFromGithub } = await import("../../src/features/projects/start-from-github.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: { open: "Start from GitHub", search: "Search repositories" },
  "pt-BR": { open: "Começar pelo GitHub", search: "Buscar repositórios" },
};

/** The dialog on a fake host: `repos` answers each `github.repos` read, so a test can hold one. */
async function openDialog(language: "en" | "pt-BR", repos: (query: unknown) => unknown) {
  const asked: unknown[] = [];
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.hostRequest = (async (_host: string, type: string, payload: unknown) => {
    if (type !== "github.repos") return { ok: true, data: { issues: [] } };
    asked.push(payload);
    return { ok: true, data: { repos: await repos(payload) } };
  }) as typeof store.hostRequest;
  render(
    <TContext.Provider value={store.i18n.t}>
      <StartFromGithub store={store} hostId="h" onStarted={() => {}} />
    </TContext.Provider>,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: WORDS[language].open }));
  });
  await settle(() => asked.length === 1, 1500, "the first read of the repositories");
  return { asked };
}

/** What Enter in the search field does in a browser: submits the form around it. */
const enter = async (label: string) => {
  const form = screen.queryByLabelText(label)?.closest("form") ?? null;
  expect(form).not.toBeNull();
  await act(async () => {
    fireEvent.submit(form as HTMLFormElement);
  });
};

describe.each(["en", "pt-BR"] as const)(
  "start from GitHub: Enter in the search (%s)",
  (language) => {
    const words = WORDS[language];

    test("Enter searches for what was typed", async () => {
      const page = await openDialog(language, () => []);
      await act(async () => {
        fireEvent.change(screen.getByLabelText(words.search), { target: { value: " octo " } });
      });
      await enter(words.search);
      await settleMaybe(() => page.asked.length === 2, 1500);
      expect(page.asked).toEqual([{}, { query: "octo" }]);
    });

    test("a second Enter while the search runs sends nothing", async () => {
      let release: (value: unknown) => void = () => {};
      let reads = 0;
      const page = await openDialog(language, () =>
        ++reads === 1 ? [] : new Promise((resolve) => (release = resolve)),
      );
      await enter(words.search);
      await enter(words.search);
      await stays(() => page.asked.length <= 2, 300, "one search, not two");
      expect(page.asked.length).toBe(2);
      await act(async () => release([]));
    });
  },
);
