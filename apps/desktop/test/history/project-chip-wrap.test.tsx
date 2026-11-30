import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { en } from "../../src/i18n/en.ts";
import { ptBR } from "../../src/i18n/pt-BR.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HistoryList } = await import("../../src/features/history/history-list.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);
const settle = waiter(3000);

// A folder name a person chose: 80 characters with no space to break at.
const LONG = "client-portal-".repeat(5).concat("backend");

// Issue #5183: the "Project: <name>" line above the list had no wrap rule, so a long folder name ran
// past the window at 360 px. happy-dom has no layout: `wrap-anywhere` is the rule that lets it break.
describe.each([
  ["en", en],
  ["pt-BR", ptBR],
] as const)("history: a long project name in the filter line (%s)", (language, words) => {
  test("the name breaks anywhere, so the line stays inside the window", async () => {
    const store = new AppStore(memoryPlatform(false, language).platform);
    await store.i18n.setLang(language);
    store.history.list = (async () => ({
      sessions: [],
      automatedCount: 0,
      nextCursor: null,
    })) as unknown as typeof store.history.list;
    render(
      <TContext.Provider value={store.i18n.t}>
        <HistoryList
          store={store}
          hostId="h"
          hostName="alfa"
          density="compact"
          openId={null}
          onOpen={() => {}}
          initial={{ projectKey: `host:h:/work/${LONG}` }}
        />
      </TContext.Provider>,
    );
    const said = words.historyUi.project.replace("{name}", LONG);
    await settle(() => screen.queryByText(said) !== null);
    expect(screen.queryByText(said)?.classList.contains("wrap-anywhere")).toBe(true);
  });
});
