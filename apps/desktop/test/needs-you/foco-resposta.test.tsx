import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe, stays } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(() => cleanup());

/**
 * Needs you, keyboard focus once the chosen thing is gone: the card (or the loop's button) that had
 * the focus leaves with its entry and the browser leaves the focus on the page body. With another
 * request waiting the focus goes to its card (#187); with none it goes to the page heading.
 */
const request = (id: string) => ({
  requestId: id,
  toolName: "Bash",
  input: { command: `echo ${id}` },
  createdAt: "2026-11-04T13:00:00Z",
});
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
      pendingPermissions: pending.map(request),
    },
  ],
});
const LOOP = {
  hostId: "h",
  from: "ana",
  to: "bia",
  message: "ana and bia keep answering",
  at: "2026-11-04T13:00:00Z",
};

type Patch = { hosts?: object[]; loopAlerts?: object[]; finished?: object[]; finishedLook?: null };

async function mount(lang: "en" | "pt-BR", patch: Patch) {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  render(<App store={store} />);
  const update = (p: Patch) =>
    act(async () => (store as unknown as { update(p: object): void }).update(p));
  await act(async () => {
    store.router.push({ name: "needs-you" });
  });
  await update(patch);
  return { update, title: translator(lang)("needsYou.title") };
}

const heading = () => document.querySelector<HTMLElement>("main h1");
const card = (id: string) =>
  document.querySelector<HTMLElement>(`[data-slot='approval-card'][data-request-id='${id}']`);
const rowOf = (text: string) =>
  [...document.querySelectorAll<HTMLElement>("main li button")].find((b) =>
    b.textContent?.includes(text),
  );

describe.each(["en", "pt-BR"] as const)("needs-you-focus-after-answer (%s)", (lang) => {
  test("the last request answered gives the focus to the page heading", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1"])] });
    await act(async () => fireEvent.click(rowOf("echo r1") as HTMLElement));
    await settle(() => card("r1") === document.activeElement, 3000, "the chosen card is focused");
    await act(async () => fireEvent.keyDown(card("r1") as HTMLElement, { key: "a" }));
    await update({ hosts: [hostWith([])] });
    const landed = await settleMaybe(() => document.activeElement === heading(), 1000);
    const onBody = document.activeElement === document.body;
    expect({ onHeading: landed, onBody }).toEqual({ onHeading: true, onBody: false });
  });

  test("with another request waiting the focus goes to its card, not the heading", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1", "r2"])] });
    await act(async () => fireEvent.click(rowOf("echo r1") as HTMLElement));
    await settle(() => card("r1") === document.activeElement, 3000, "the chosen card is focused");
    await act(async () => fireEvent.keyDown(card("r1") as HTMLElement, { key: "a" }));
    await update({ hosts: [hostWith(["r2"])] });
    const landed = await settleMaybe(() => document.activeElement === card("r2"), 1000);
    expect(landed).toBe(true);
  });

  test("a focus the person moved elsewhere meanwhile stays where it is", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1"])] });
    await act(async () => fireEvent.click(rowOf("echo r1") as HTMLElement));
    await settle(() => card("r1") === document.activeElement, 3000, "the chosen card is focused");
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    elsewhere.focus();
    await update({ hosts: [hostWith([])] });
    try {
      await stays(
        () => document.activeElement === elsewhere,
        300,
        "the focus stays where the person put it",
      );
    } finally {
      elsewhere.remove();
    }
  });

  test("a loop released with nothing else waiting gives the focus to the page heading", async () => {
    const { update } = await mount(lang, { hosts: [hostWith([])], loopAlerts: [LOOP] });
    await act(async () => fireEvent.click(rowOf("ana") as HTMLElement));
    const release = [...document.querySelectorAll<HTMLElement>("main button")].find(
      (b) => b.textContent === translator(lang)("needsYou.release"),
    ) as HTMLElement;
    release.focus();
    await update({ loopAlerts: [] });
    const landed = await settleMaybe(() => document.activeElement === heading(), 1000);
    expect(landed).toBe(true);
  });
  test("closing the detail by hand is not an entry going: the heading takes no focus", async () => {
    const finished = {
      key: "h/s2",
      hostId: "h",
      sessionId: "s2",
      name: "Docs rewrite",
      outcome: "done",
      at: "2026-11-04T12:00:00.000Z",
      files: 2,
    };
    await mount(lang, { hosts: [hostWith([])], finished: [finished], finishedLook: null });
    await act(async () => fireEvent.click(rowOf("Docs rewrite") as HTMLElement));
    const inDetail = document.querySelector<HTMLElement>("main h2 ~ div button, main h2 ~ button");
    expect(inDetail !== null).toBe(true);
    inDetail?.focus();
    await act(async () => fireEvent.keyDown(inDetail as HTMLElement, { key: "Escape" }));
    const detailGone = await settleMaybe(
      () =>
        ![...document.querySelectorAll("main h2")].some((h) => h.textContent === "Docs rewrite"),
      1000,
    );
    expect(detailGone).toBe(true);
    await stays(() => document.activeElement !== heading(), 300, "the heading takes no focus");
  });
});
