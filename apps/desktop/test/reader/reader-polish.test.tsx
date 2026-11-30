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

/** One long word of a path: it has no break point, so the sentence needs a wrap rule at 360 px. */
const LONG = `/home/ana/${"a-deep-project-folder-with-a-long-name".repeat(3)}`;

const session = (cwd: string, maybeActive = false) => ({
  claudeSessionId: "s1",
  title: "Review the build",
  cwd,
  lastTs: "2026-09-01T10:00:00.000Z",
  origin: "flightdeck" as const,
  maybeActive,
  automated: false,
});
const message = (uuid: string) => ({
  kind: "message" as const,
  uuid,
  role: "user" as const,
  text: `text ${uuid}`,
});

/** The reader on a host that allows `/home`, over pages the test supplies. */
async function reader(
  lang: "en" | "pt-BR",
  answer: (cursor: string | undefined) => unknown,
  resume: () => Promise<string | null> = async () => "managed",
) {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  await store.i18n.setLang(lang);
  store.history.get = (async (_host: string, _id: string, cursor?: string) =>
    answer(cursor)) as unknown as typeof store.history.get;
  store.history.resume = resume as unknown as typeof store.history.resume;
  // The host's allowed folders come from the state: nothing connected, so the test puts the host there.
  const hidden = store as unknown as { state: Record<string, unknown> };
  hidden.state = {
    ...hidden.state,
    hosts: [
      {
        id: "h",
        name: "alfa",
        status: "online",
        hostInfo: { daemonVersion: "x", features: [] },
        info: { allowedRoots: ["/home"] },
        sessions: [],
      },
    ],
  };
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

const button = (name: string) => screen.queryByRole("button", { name }) as HTMLElement | null;
const press = async (el: HTMLElement | null) => {
  expect(el).not.toBeNull();
  await act(async () => {
    el?.focus();
    fireEvent.click(el as HTMLElement);
  });
};

// #5105: the blocked note names the session's folder, which can be one long word.
describe("the note that blocks Continue wraps a long folder (#5105)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const t = translator(lang);
    test.each(["reader.outside", "reader.gone"] as const)(`${lang}: %s`, async (key) => {
      // `reader.outside`: the folder is not under /home, which the host allows.
      const folder = key === "reader.outside" ? `/elsewhere${LONG}` : LONG;
      await reader(lang, () => ({
        session: session(folder),
        messages: [],
        nextCursor: null,
        prevCursor: null,
        ...(key === "reader.gone" ? { cwdExists: false } : {}),
      }));
      const sentence = t(key, { folder });
      expect(await settleMaybe(() => screen.queryByText(sentence) !== null)).toBe(true);
      expect(screen.queryByText(sentence)?.className.includes("wrap-anywhere") ?? false).toBe(true);
    });
  }
});

// #5106: the question the reader asks before it resumes a session that may be in use.
describe("the Continue anyway question gives the focus back (#5106)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const t = translator(lang);
    const open = async (resume?: () => Promise<string | null>) => {
      await reader(
        lang,
        () => ({
          session: session("/home/ana/app", true),
          messages: [],
          nextCursor: null,
          prevCursor: null,
        }),
        resume,
      );
      expect(await settleMaybe(() => button(t("reader.continue")) !== null)).toBe(true);
      await press(button(t("reader.continue")));
      expect(button(t("reader.continueAnyway"))).not.toBeNull();
    };
    test(`${lang}: Cancel puts the focus back on Continue`, async () => {
      await open();
      await press(button(t("common.cancel")));
      const on = document.activeElement === button(t("reader.continue"));
      expect(on, `the focus is on ${document.activeElement?.tagName}`).toBe(true);
    });
    test(`${lang}: a start the host refuses puts the focus back on Continue`, async () => {
      await open(async () => null);
      await press(button(t("reader.continueAnyway")));
      expect(
        await settleMaybe(() => document.activeElement === button(t("reader.continue")), 1000),
      ).toBe(true);
    });
  }
});

// #5107: Load earlier goes away when the first page is read.
describe("Load earlier hands the focus to the transcript when it goes away (#5107)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const t = translator(lang);
    const pages = (cursor: string | undefined) =>
      cursor === "p1"
        ? {
            session: session("/home/ana/app"),
            messages: [message("m1")],
            nextCursor: null,
            prevCursor: null,
          }
        : {
            session: session("/home/ana/app"),
            messages: [message("m2")],
            nextCursor: null,
            prevCursor: "p1",
          };
    test(`${lang}: the last older page leaves the focus in the transcript`, async () => {
      await reader(lang, pages);
      expect(await settleMaybe(() => button(t("reader.loadPrevious")) !== null)).toBe(true);
      await press(button(t("reader.loadPrevious")));
      expect(await settleMaybe(() => button(t("reader.loadPrevious")) === null)).toBe(true);
      const log = screen.queryByRole("log", { name: t("reader.transcript") });
      expect(
        log !== null && log.contains(document.activeElement),
        `the focus is on ${document.activeElement?.tagName}`,
      ).toBe(true);
    });
  }
});
