import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { NeedsYou } = await import("../../src/features/needs-you/page.tsx");

afterEach(() => cleanup());

/**
 * A name with no space in it (a branch, a path) has nowhere to break: the summary scrolls only up
 * and down, so at 360 px it would run past the edge. happy-dom has no layout, so the tests read
 * the classes that let the text break.
 */
const LONG = `feature/${"very-long-branch-name-".repeat(5)}end`;
const NOW = Date.parse("2026-11-09T08:00:00.000Z");
const SINCE = "2026-11-09T00:00:00.000Z";
const AT = "2026-11-09T06:00:00.000Z";
const list = <T,>(items: T[]) => ({ items, total: items.length });

function open(lang: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, lang).platform, { now: () => NOW });
  store.i18n.start();
  (store as unknown as { update(patch: object): void }).update({
    hosts: [{ id: "h1", name: LONG, status: "online", sessions: [] }],
    away: {
      since: SINCE,
      hosts: [
        {
          hostId: "h1",
          hostName: LONG,
          result: {
            since: SINCE,
            sessions: list([{ id: "s1", name: LONG, cwd: "/work/web", at: AT }]),
            reviewCards: list([{ cardId: "c1", projectId: "p1", title: LONG, at: AT }]),
            prs: list([
              {
                cardId: "c2",
                projectId: "p1",
                title: LONG,
                at: AT,
                prUrl: "https://x/1",
                outcome: "merged",
              },
            ]),
            failedRuns: list([
              {
                runId: "r1",
                cardId: "c9",
                projectId: "p9",
                workflowName: LONG,
                reasonKey: null,
                reasonParams: null,
                at: AT,
              },
            ]),
            quota: [],
          },
        },
      ],
      unreached: [LONG],
      dismissed: false,
    },
  });
  return render(
    <NeedsYou
      store={store}
      state={store.getState()}
      go={() => {}}
      onOpenRequest={() => {}}
    />,
  );
}

const breaks = (el: Element) => /\b(break-words|wrap-anywhere|break-all)\b/.test(el.className);
/** The innermost elements of the summary that hold the name as their text. */
const holders = () =>
  [
    ...(screen
      .queryByRole("region", { name: /While you were away|Enquanto você esteve fora/ })
      ?.querySelectorAll("*") ?? []),
  ].filter((el) => el.textContent?.includes(LONG) && ![...el.children].some((c) => c.textContent?.includes(LONG)));

describe.each(["en", "pt-BR"] as const)("while-away-long-text (%s)", (lang) => {
  test("every line of the summary that holds a name with no space can break inside it", () => {
    open(lang);
    const found = holders();
    expect({
      // the host heading, 4 lines (session, card, PR, run) and the unreached host's note
      count: found.length,
      unbreakable: found.filter((el) => !breaks(el)).map((el) => el.tagName),
    }).toEqual({ count: 6, unbreakable: [] });
  });
});
