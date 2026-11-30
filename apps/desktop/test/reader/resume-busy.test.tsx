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

const LONG_TITLE = `Review the build and the release notes, then ${"explain every failing check ".repeat(6)}`;

const session = (maybeActive: boolean) => ({
  claudeSessionId: "s1",
  title: LONG_TITLE,
  cwd: "/home/ana/app",
  lastTs: "2026-09-01T10:00:00.000Z",
  origin: "flightdeck" as const,
  maybeActive,
  automated: false,
});

/** The reader on a host that allows `/home`, whose resume stays pending until the test lets it go. */
async function reader(lang: "en" | "pt-BR", maybeActive = false) {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  await store.i18n.setLang(lang);
  store.history.get = (async () => ({
    session: session(maybeActive),
    messages: [],
    nextCursor: null,
    prevCursor: null,
  })) as unknown as typeof store.history.get;
  store.terminals.embedded = () => true;
  const asked: boolean[] = [];
  let answer: (id: string | null) => void = () => {};
  store.history.resume = ((_host: string, _id: string, force: boolean) => {
    asked.push(force);
    return new Promise<string | null>((resolve) => {
      answer = resolve;
    });
  }) as unknown as typeof store.history.resume;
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
  return { asked, finish: (id: string | null) => answer(id) };
}

const button = (name: string) => screen.queryByRole("button", { name }) as HTMLElement | null;
const press = async (el: HTMLElement | null) => {
  expect(el).not.toBeNull();
  await act(async () => {
    el?.focus();
    fireEvent.click(el as HTMLElement);
  });
};

// #5428: Continue stays enabled while the host answers, so a second press started a second
// managed session on the same transcript.
describe("Continue starts one session however often it is pressed (#5428)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const t = translator(lang);
    test(`${lang}: a second press of Continue while the host answers does nothing`, async () => {
      const { asked, finish } = await reader(lang);
      expect(await settleMaybe(() => button(t("reader.continue")) !== null)).toBe(true);
      await press(button(t("reader.continue")));
      await press(button(t("reader.continue")));
      expect(asked).toEqual([false]);
      await act(async () => finish(null));
    });

    test(`${lang}: while the host answers a continued session, Continue is off and asks nothing`, async () => {
      const { asked, finish } = await reader(lang, true);
      expect(await settleMaybe(() => button(t("reader.continue")) !== null)).toBe(true);
      await press(button(t("reader.continue")));
      await press(button(t("reader.continueAnyway")));
      expect(asked).toEqual([true]);
      expect((button(t("reader.continue")) as HTMLButtonElement).disabled).toBe(true);
      await act(async () => finish(null));
      expect(
        await settleMaybe(
          () => (button(t("reader.continue")) as HTMLButtonElement).disabled === false,
        ),
      ).toBe(true);
    });

    test(`${lang}: while the host answers, Open Claude here is off too`, async () => {
      const { finish } = await reader(lang);
      expect(await settleMaybe(() => button(t("reader.continue")) !== null)).toBe(true);
      await press(button(t("reader.continue")));
      expect((button(t("claudeHere.resume")) as HTMLButtonElement).disabled).toBe(true);
      await act(async () => finish(null));
      expect(
        await settleMaybe(
          () => (button(t("claudeHere.resume")) as HTMLButtonElement).disabled === false,
        ),
      ).toBe(true);
    });

    test(`${lang}: a refused start after Continue anyway gives Continue the focus`, async () => {
      const { finish } = await reader(lang, true);
      expect(await settleMaybe(() => button(t("reader.continue")) !== null)).toBe(true);
      await press(button(t("reader.continue")));
      await press(button(t("reader.continueAnyway")));
      await act(async () => finish(null));
      expect(
        await settleMaybe(() => document.activeElement === button(t("reader.continue")), 1000),
      ).toBe(true);
    });

    test(`${lang}: a refused start leaves the focus where the person moved it`, async () => {
      const { finish } = await reader(lang, true);
      expect(await settleMaybe(() => button(t("reader.continue")) !== null)).toBe(true);
      await press(button(t("reader.continue")));
      await press(button(t("reader.continueAnyway")));
      const other = button(t("reader.copyCommand")) as HTMLElement;
      await act(async () => other.focus());
      await act(async () => finish(null));
      expect(
        await settleMaybe(
          () => (button(t("reader.continue")) as HTMLButtonElement).disabled === false,
        ),
      ).toBe(true);
      expect(document.activeElement === other).toBe(true);
    });
  }
});

// #5429: the header cuts a long title, so the full text must be there for the tooltip.
describe("the reader's header keeps the full title (#5429)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a long title is the header's tooltip`, async () => {
      await reader(lang);
      const titleOf = () =>
        document.querySelector('[data-slot="page-title"]')?.getAttribute("title") ?? "";
      expect(await settleMaybe(() => titleOf() === LONG_TITLE)).toBe(true);
      expect(titleOf()).toBe(LONG_TITLE);
    });
  }
});
