import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

afterEach(() => cleanup());

/**
 * A quiet session's name and a loop's message have no space to break at (a branch, a path): the
 * detail pane scrolls only up and down, so they need a wrap class or they run past the edge of a
 * narrow window. happy-dom has no layout, so the tests read the classes.
 */
const LONG = `feature/${"very-long-branch-name-".repeat(5)}end`;

async function open(lang: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, lang).platform, {
    now: () => Date.parse("2026-11-08T12:00:00.000Z"),
  });
  render(<App store={store} />);
  await act(async () => {
    store.router.push({ name: "needs-you" });
    (store as unknown as { update(p: object): void }).update({
      hosts: [
        {
          id: "h",
          name: "alfa",
          status: "online",
          sessions: [
            {
              id: "s1",
              name: LONG,
              cwd: "/p",
              status: "running",
              quietSince: "2026-11-08T11:00:00.000Z",
              pendingPermissions: [],
            },
          ],
        },
      ],
      loopAlerts: [
        { hostId: "h", from: "ping", to: "pong", message: LONG, at: "2026-11-08T11:50:00.000Z" },
      ],
    });
  });
}

const detailLine = () =>
  [...document.querySelectorAll<HTMLElement>("main p")].find(
    (el) => el.textContent?.includes(LONG) && !el.closest("li"),
  );
const rowWith = (word: string) =>
  [...document.querySelectorAll<HTMLElement>("main li button")].find((b) =>
    b.textContent?.includes(word),
  ) as HTMLElement;
const breaks = (el: HTMLElement | undefined) =>
  el !== undefined && /\b(break-words|wrap-anywhere|break-all)\b/.test(el.className);

describe.each(["en", "pt-BR"] as const)("needs-you long detail (%s)", (lang) => {
  test("a quiet session's name with no space breaks inside the detail pane", async () => {
    await open(lang);
    await act(async () => fireEvent.click(rowWith(LONG)));
    const line = detailLine();
    expect({ shown: line !== undefined, breaks: breaks(line) }).toEqual({
      shown: true,
      breaks: true,
    });
  });

  test("a loop's message with no space breaks inside the detail pane", async () => {
    await open(lang);
    await act(async () => fireEvent.click(rowWith("ping")));
    const line = detailLine();
    expect({ shown: line !== undefined, breaks: breaks(line) }).toEqual({
      shown: true,
      breaks: true,
    });
  });
});
