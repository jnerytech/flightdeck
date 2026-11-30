import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HistoryList } = await import("../../src/features/history/history-list.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

const session = (id: string, title: string) => ({
  claudeSessionId: id,
  title,
  cwd: "/home/ana/app",
  lastTs: "2026-09-01T10:00:00.000Z",
  origin: "flightdeck" as const,
  maybeActive: false,
  automated: false,
});
const LIST = {
  sessions: [session("s-1", "Review the build"), session("s-2", "Fix the flaky test")],
  automatedCount: 0,
  nextCursor: null,
};

/** The history list of a host, drawn as a person leaves a reader they closed (`closed`: that session). */
async function list(lang: "en" | "pt-BR", view: "list" | "cards", closed?: string) {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  await store.i18n.setLang(lang);
  store.viewPrefs.saveHubView(view);
  if (closed) store.history.markClosed(closed);
  store.history.list = (async () => LIST) as unknown as typeof store.history.list;
  render(
    <TContext.Provider value={translator(lang)}>
      <HistoryList
        store={store}
        hostId="h"
        hostName="alfa"
        density="compact"
        openId={null}
        onOpen={() => {}}
      />
    </TContext.Provider>,
  );
  return store;
}

const rowButton = (title: string) =>
  screen.queryByRole("button", { name: new RegExp(title) }) as HTMLElement | null;

// #5431: Esc or Back closes the reader, the element that had the focus goes with it, and the
// focus fell on the page body instead of the session the person had open.
describe("closing the reader gives the focus back to its row (#5431)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    for (const view of ["list", "cards"] as const) {
      test(`${lang}, ${view}: the list puts the focus on the closed session's row`, async () => {
        await list(lang, view, "s-2");
        expect(await settleMaybe(() => rowButton("Fix the flaky test") !== null)).toBe(true);
        expect(
          await settleMaybe(() => document.activeElement === rowButton("Fix the flaky test"), 1000),
        ).toBe(true);
      });
    }

    test(`${lang}: a focus the person already put elsewhere stays there`, async () => {
      const outside = document.body.appendChild(document.createElement("button"));
      outside.focus();
      await list(lang, "list", "s-2");
      expect(await settleMaybe(() => rowButton("Fix the flaky test") !== null)).toBe(true);
      expect(document.activeElement === outside).toBe(true);
      outside.remove();
    });

    test(`${lang}: a closed session that is not in the list leaves the focus alone and the note is spent`, async () => {
      const store = await list(lang, "list", "gone");
      expect(await settleMaybe(() => rowButton("Fix the flaky test") !== null)).toBe(true);
      expect(document.activeElement === document.body).toBe(true);
      expect(await settleMaybe(() => store.history.takeClosed() === null)).toBe(true);
    });

    test(`${lang}: a list drawn with no closed reader leaves the focus alone`, async () => {
      await list(lang, "list");
      expect(await settleMaybe(() => rowButton("Fix the flaky test") !== null)).toBe(true);
      expect(document.activeElement === document.body).toBe(true);
    });
  }
});
