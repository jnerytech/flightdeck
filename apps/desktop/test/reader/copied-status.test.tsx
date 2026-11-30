import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe } from "../wait.ts";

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

/** The reader on a host whose page reads fine and whose clipboard answers `landed`. */
async function reader(lang: "en" | "pt-BR", landed: boolean) {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  await store.i18n.setLang(lang);
  store.history.get = (async () => PAGE) as unknown as typeof store.history.get;
  store.system.copyText = async () => landed;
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

/** The status that sits in the header controls: the only one the copy writes to. */
const copyStatus = () =>
  document.querySelector<HTMLElement>('[data-slot="session-controls"] output');
const statusText = () => copyStatus()?.textContent ?? null;

// #5200: "Command copied" was a span added after the copy, which a screen reader does not announce;
// the status element must be in the page before the press, so what lands in it is read out.
describe("the transcript reader announces that the command was copied (#5200)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const t = translator(lang);
    test(`${lang}: an empty status is in the page before the copy and holds the copied text after it`, async () => {
      await reader(lang, true);
      await settle(
        () => screen.queryByRole("button", { name: t("reader.copyCommand") }) !== null,
        3000,
        "the copy button",
      );
      const before = statusText();
      await act(async () => {
        fireEvent.click(
          screen.queryByRole("button", { name: t("reader.copyCommand") }) as HTMLElement,
        );
      });
      await settleMaybe(() => statusText() === t("reader.copied"));
      expect({
        emptyBefore: before === "",
        heldAfter: statusText() === t("reader.copied"),
      }).toEqual({
        emptyBefore: true,
        heldAfter: true,
      });
    });
  }
});
