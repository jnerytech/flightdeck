import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TranscriptReader } = await import("../../src/features/history/transcript-reader.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");

afterEach(cleanup);

const PAGE = {
  session: {
    claudeSessionId: "s1",
    title: "Review the build",
    cwd: "/home/ana/app",
    lastTs: "2026-09-01T10:00:00.000Z",
    origin: "flightdeck",
    maybeActive: false,
    automated: false,
  },
  messages: [],
  nextCursor: null,
  prevCursor: null,
};

/** The reader on a host whose pages answer in turn: a page, or `null` for a refused read. */
async function reader(lang: "en" | "pt-BR", answers: Array<typeof PAGE | null>) {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  await store.i18n.setLang(lang);
  store.history.get = (async () =>
    answers.length > 1 ? answers.shift() : answers[0]) as unknown as typeof store.history.get;
  render(
    <TContext.Provider value={translator(lang)}>
      <TooltipProvider>
        <TranscriptReader
          store={store}
          target={{ hostId: "h", claudeSessionId: "s1" }}
          hostName="alfa"
          onResumed={() => {}}
        />
      </TooltipProvider>
    </TContext.Provider>,
  );
}

// #4814: the pressed Try again leaves the page while the page is read; the focus must land in the reader.
describe("the transcript reader moves the focus after Try again (#4814)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const t = translator(lang);
    test(`${lang}: after Try again reads the page, the focus is on the reader's first enabled button`, async () => {
      await reader(lang, [null, PAGE]);
      expect(
        await settleMaybe(() => screen.queryByRole("button", { name: t("reader.retry") }) !== null),
      ).toBe(true);
      const again = screen.queryByRole("button", { name: t("reader.retry") }) as HTMLElement;
      await act(async () => {
        again.focus();
        fireEvent.click(again);
      });
      expect(
        await settleMaybe(
          () => screen.queryByRole("button", { name: t("reader.copyCommand") }) !== null,
        ),
      ).toBe(true);
      const first = screen.queryByRole("button", { name: t("reader.copyCommand") });
      expect(first).not.toBeNull();
      expect(await settleMaybe(() => document.activeElement === first, 1000)).toBe(true);
    });
  }
});
