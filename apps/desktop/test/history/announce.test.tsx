import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe, waiter } from "../wait.ts";

registerDom();
const { cleanup, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HistoryList } = await import("../../src/features/history/history-list.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);
const settle = waiter(3000);

const session = (n: number) => ({
  claudeSessionId: `s-${n}`,
  title: `Session ${n}`,
  cwd: "/home/ana/app",
  lastTs: "2026-09-01T10:00:00.000Z",
  origin: "flightdeck",
  maybeActive: false,
  automated: false,
});

/** What the status line of the list says now: the one place a screen reader hears the outcome of a read. */
const said = () => document.querySelector('[data-slot="history-live"]')?.textContent ?? null;

/** Renders the list over a host whose read answers `sessions`, or never answers when it is `null`. */
async function open(
  language: "en" | "pt-BR",
  sessions: ReturnType<typeof session>[] | null,
  initial?: { cwd: string },
) {
  const store = new AppStore(memoryPlatform(false, language).platform);
  await store.i18n.setLang(language);
  store.history.list = (() =>
    sessions === null
      ? new Promise(() => {})
      : Promise.resolve({
          sessions,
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
        {...(initial ? { initial } : {})}
      />
    </TContext.Provider>,
  );
}

// Issue #5378: once a read of the list ended, nothing was spoken: the loading line went away and the
// list or the empty text that replaced it is not a live region. A status line says the outcome. An
// empty list says "No sessions", not the sentence the screen already shows, so the page does not read
// the same words twice; the reason (the filters, the hidden automated runs) stays in the visible text.
describe.each([
  ["en", "3 sessions", "1 session", "No sessions"],
  ["pt-BR", "3 sessões", "1 sessão", "Nenhuma sessão"],
] as const)("history: the outcome of a read is announced (%s)", (language, three, one, none) => {
  test("a list of three says how many sessions it holds", async () => {
    await open(language, [session(1), session(2), session(3)]);
    expect(await settleMaybe(() => said() === three, 3000)).toBe(true);
  });

  test("a list of one says it in the singular", async () => {
    await open(language, [session(1)]);
    expect(await settleMaybe(() => said() === one, 3000)).toBe(true);
  });

  test("an empty list says so in the status line", async () => {
    await open(language, [], { cwd: "/nowhere" });
    expect(await settleMaybe(() => said() === none, 3000)).toBe(true);
  });

  test("a read that has not answered says nothing yet", async () => {
    await open(language, null);
    await settle(() => document.querySelector('[aria-busy="true"]') !== null);
    expect(said()).toBe("");
  });
});
