import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(() => cleanup());

// Issue #5401: the last request answered leaves the focus on the page heading; the empty queue is said
// as its description, since the answered card (and its own status line) left with the entry.
const hostWith = (pending: string[]) => ({
  id: "h",
  name: "alfa",
  status: "online",
  sessions: [
    {
      id: "s1",
      name: "Backend tests",
      cwd: "/p",
      status: "idle",
      pendingPermissions: pending.map((id) => ({
        requestId: id,
        toolName: "Bash",
        input: { command: `echo ${id}` },
        createdAt: "2026-11-04T13:00:00Z",
      })),
    },
  ],
});

const heading = () => document.querySelector<HTMLElement>("main h1");
const described = () => {
  const ids = (heading()?.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
};

describe.each(["en", "pt-BR"] as const)("needs-you-empty-described (%s)", (lang) => {
  async function mount(pending: string[]) {
    const store = new AppStore(memoryPlatform(false, lang).platform);
    render(<App store={store} />);
    const update = (p: object) =>
      act(async () => (store as unknown as { update(p: object): void }).update(p));
    await act(async () => {
      store.router.push({ name: "needs-you" });
    });
    await update({ hosts: [hostWith(pending)] });
    return update;
  }

  test("an empty queue describes the heading by its empty sentence", async () => {
    const update = await mount(["r1"]);
    const row = [...document.querySelectorAll<HTMLElement>("main li button")].find((b) =>
      b.textContent?.includes("echo r1"),
    );
    await act(async () => fireEvent.click(row as HTMLElement));
    await update({ hosts: [hostWith([])] });
    await settle(() => document.activeElement === heading(), 3000, "the heading has the focus");
    expect(described()).toBe(translator(lang)("needsYou.empty"));
  });

  test("a queue with a request gives the heading no description", async () => {
    await mount(["r1"]);
    expect(heading()?.getAttribute("aria-describedby")).toBeNull();
  });
});
