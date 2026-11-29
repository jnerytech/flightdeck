import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

afterEach(() => cleanup());

/**
 * A name with no space in it (a branch, a path) has nowhere to break: in the detail pane, which
 * scrolls only up and down, it would run past the edge on a narrow window. happy-dom has no
 * layout, so the tests read the classes that let the text break.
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
              status: "idle",
              pendingPermissions: [
                {
                  requestId: "r1",
                  toolName: "Bash",
                  input: { command: "npm test" },
                  createdAt: "2026-11-08T11:55:00Z",
                },
              ],
            },
          ],
        },
      ],
      finished: [
        {
          key: "h/s2",
          hostId: "h",
          sessionId: "s2",
          name: LONG,
          outcome: "done",
          at: "2026-11-08T11:50:00.000Z",
          files: 2,
        },
      ],
      finishedLook: null,
    });
  });
}

const detailLineWith = (tag: string) =>
  [...document.querySelectorAll<HTMLElement>(`main ${tag}`)].find(
    (el) => el.textContent?.includes(LONG) && !el.closest("li"),
  );
const rowWith = (word: string) =>
  [...document.querySelectorAll<HTMLElement>("main li button")].find((b) =>
    b.textContent?.includes(word),
  ) as HTMLElement;
const breaks = (el: HTMLElement | undefined) =>
  el !== undefined && /\b(break-words|wrap-anywhere|break-all)\b/.test(el.className);

describe.each(["en", "pt-BR"] as const)("needs-you-long-text (%s)", (lang) => {
  test("a request's session name with no space breaks inside the detail pane", async () => {
    await open(lang);
    await act(async () => fireEvent.click(rowWith("npm test")));
    const line = detailLineWith("p");
    expect({ shown: line !== undefined, breaks: breaks(line) }).toEqual({
      shown: true,
      breaks: true,
    });
  });

  test("a finished session's name with no space breaks inside the detail pane", async () => {
    await open(lang);
    const finished = [...document.querySelectorAll<HTMLElement>("main li button")].find(
      (b) => b.textContent?.includes(LONG) && !b.textContent.includes("npm test"),
    ) as HTMLElement;
    await act(async () => fireEvent.click(finished));
    const title = detailLineWith("h2");
    expect({ shown: title !== undefined, breaks: breaks(title) }).toEqual({
      shown: true,
      breaks: true,
    });
  });
});
