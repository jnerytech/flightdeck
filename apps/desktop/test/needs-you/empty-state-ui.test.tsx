import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(() => cleanup());

/**
 * Needs you, the last thing leaves while the person is on it: the page turns to its empty notice and
 * the focus must land on the page heading, not on the body. A request answered and a loop released
 * are in foco-resposta; here a watch that resumes and a finished session that is no longer listed.
 */
const WATCH = {
  cardId: "c1",
  enabled: true,
  status: "needs_you",
  reason: "CI stayed red",
  rounds: [],
};
const FINISH = {
  key: "h/s2",
  hostId: "h",
  sessionId: "s2",
  name: "Docs rewrite",
  outcome: "done",
  at: "2026-11-04T12:00:00.000Z",
  files: 2,
};

async function mount(lang: "en" | "pt-BR", patch: object) {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  render(<App store={store} />);
  const update = (p: object) =>
    act(async () => (store as unknown as { update(p: object): void }).update(p));
  await act(async () => {
    store.router.push({ name: "needs-you" });
  });
  await update({ hosts: [{ id: "h", name: "alfa", status: "online", sessions: [] }], ...patch });
  return { update, t: translator(lang) };
}

const heading = () => document.querySelector<HTMLElement>("main h1");
const rowOf = (text: string) =>
  [...document.querySelectorAll<HTMLElement>("main li button")].find((b) =>
    b.textContent?.includes(text),
  );
const buttonNamed = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("main button")].find((b) => b.textContent === name);

describe.each(["en", "pt-BR"] as const)("needs-you-empty-state (%s)", (lang) => {
  test("the last watch resumed gives the focus to the page heading", async () => {
    const { update, t } = await mount(lang, { watches: { "h/c1": WATCH } });
    await act(async () => fireEvent.click(rowOf("c1") as HTMLElement));
    (buttonNamed(t("watchUi.resume")) as HTMLElement).focus();
    await update({ watches: {} });
    const landed = await settleMaybe(() => document.activeElement === heading(), 1000);
    const onBody = document.activeElement === document.body;
    expect({ onHeading: landed, onBody }).toEqual({ onHeading: true, onBody: false });
  });

  test("the last finished session no longer listed gives the focus to the page heading", async () => {
    const { update, t } = await mount(lang, { finished: [FINISH], finishedLook: null });
    await act(async () => fireEvent.click(rowOf("Docs rewrite") as HTMLElement));
    (buttonNamed(t("needsYou.seeChanges")) as HTMLElement).focus();
    await update({ finished: [] });
    const landed = await settleMaybe(() => document.activeElement === heading(), 1000);
    const onBody = document.activeElement === document.body;
    expect({ onHeading: landed, onBody }).toEqual({ onHeading: true, onBody: false });
  });
});
