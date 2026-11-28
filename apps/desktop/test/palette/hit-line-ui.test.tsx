import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { GlobalSearch } = await import("../../src/features/palette/ui.ts");

afterEach(cleanup);

const ONE_DAY = "2026-09-01T10:00:00.000Z";

/** The palette over a history search whose only hit has the given date and snippet. */
function open(lang: "en" | "pt-BR", hit: { ts: string | null; snippet: string }) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.palette.load = (async () => {}) as never;
  store.palette.recents = () => [];
  const state = {
    ...store.getState(),
    search: {
      query: "flamingo",
      waiting: [],
      silent: [],
      hits: [
        {
          hostId: "h1",
          hostName: "alfa",
          claudeSessionId: "s1",
          uuid: "u1",
          cwd: "/work/api",
          title: null,
          role: "user",
          cursor: "c1",
          ...hit,
        },
      ],
    },
  } as never as ReturnType<typeof store.getState>;
  render(
    <GlobalSearch
      state={state}
      store={store}
      costs={false}
      onSearch={() => {}}
      onClose={() => {}}
      onOpenHit={() => {}}
      onGo={() => {}}
    />,
  );
  const row = screen.queryByRole("option");
  expect(row).not.toBeNull();
  return (row as HTMLElement).querySelectorAll<HTMLElement>("span[title]");
}

describe.each(["en", "pt-BR"] as const)("a history hit's where line (%s)", (lang) => {
  test("a hit with no date names its host and folder and ends there (#4611)", () => {
    const [line] = open(lang, { ts: null, snippet: "the «flamingo»" });
    expect({ text: line?.textContent, title: line?.getAttribute("title") }).toEqual({
      text: "alfa · api",
      title: "alfa · /work/api",
    });
  });

  test("a hit with a date ends its line with the date", () => {
    const [line] = open(lang, { ts: ONE_DAY, snippet: "the «flamingo»" });
    const text = line?.textContent ?? "";
    expect({
      lead: text.startsWith("alfa · api · "),
      date: text.length > "alfa · api · ".length,
    }).toEqual({
      lead: true,
      date: true,
    });
  });
});

const LEAD = "we talked about the birds at the lake for a long while before the day we saw the ";
const TAIL = " near the reeds, and it stayed there until the evening came down";

describe.each(["en", "pt-BR"] as const)("a history hit's snippet (%s)", (lang) => {
  test("the match sits near the start of the line, so a narrow window still shows it (#4612)", () => {
    const [, line] = open(lang, { ts: ONE_DAY, snippet: `…${LEAD}«flamingo»${TAIL}…` });
    const text = line?.textContent ?? "";
    const before = text.slice(0, text.indexOf("flamingo"));
    expect({
      hidden: before.length <= 30,
      cut: before.startsWith("…"),
      title: line?.getAttribute("title"),
    }).toEqual({ hidden: true, cut: true, title: `…${LEAD}flamingo${TAIL}…` });
  });

  test("a match already near the start keeps the daemon's snippet as it is (#4612)", () => {
    const snippet = `a «flamingo»${TAIL}…`;
    const [, line] = open(lang, { ts: ONE_DAY, snippet });
    expect(line?.textContent).toBe(snippet.replaceAll(/[«»]/g, ""));
  });
});
