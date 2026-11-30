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

// Issue #5216: Free the pair on a loop in Needs you waits for the host and says when it refuses.
const LOOP = {
  hostId: "h",
  from: "ana",
  to: "bia",
  message: "ana and bia keep answering",
  at: "2026-11-04T13:00:00Z",
};
const HOST = { id: "h", name: "alfa", status: "online", sessions: [] };

type Released = Awaited<ReturnType<InstanceType<typeof AppStore>["messaging"]["releasePair"]>>;

async function mount(lang: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  const calls: string[] = [];
  let answer: (done: Released) => void = () => {};
  let fail: (error: Error) => void = () => {};
  store.messaging.releasePair = ((_host: string, key: string) => {
    calls.push(key);
    return new Promise<Released>((resolve, reject) => {
      answer = resolve;
      fail = reject;
    });
  }) as never;
  render(<App store={store} />);
  await act(async () => {
    store.router.push({ name: "needs-you" });
  });
  await act(async () =>
    (store as unknown as { update(p: object): void }).update({
      hosts: [HOST],
      loopAlerts: [LOOP],
    }),
  );
  const row = [...document.querySelectorAll<HTMLElement>("main button")].find((b) =>
    (b.textContent ?? "").includes("ana"),
  ) as HTMLElement;
  await act(async () => fireEvent.click(row));
  return {
    calls,
    answer: (done: Released) => act(async () => answer(done)),
    reject: () => act(async () => fail(new Error("socket closed"))),
  };
}

for (const lang of ["en", "pt-BR"] as const) {
  const t = translator(lang);
  const release = () =>
    [...document.querySelectorAll<HTMLElement>("main button")].find(
      (b) => b.textContent === t("needsYou.release"),
    ) as HTMLElement;
  const refused = () =>
    document.querySelector("main [role=alert]")?.textContent ===
    t("messagingRulesUi.releaseFailed", {
      pair: t("messagingRulesUi.pair", { a: "ana", b: "bia" }),
    });

  describe(`needs you: freeing a paused pair (${lang}, #5216)`, () => {
    test("a second press while the host answers sends no second request", async () => {
      const { calls } = await mount(lang);
      await act(async () => {
        release().focus();
        fireEvent.click(release());
      });
      await act(async () => fireEvent.click(release()));
      expect(calls.length === 1).toBe(true);
      expect(release().getAttribute("aria-busy") === "true").toBe(true);
    });

    test("a release that fails on the way says so too, not nothing", async () => {
      const { reject } = await mount(lang);
      await act(async () => fireEvent.click(release()));
      await reject();
      await settleMaybe(refused, 1000);
      expect(refused()).toBe(true);
    });

    test("a release the host refuses says so and leaves the button to press again", async () => {
      const { answer } = await mount(lang);
      await act(async () => {
        release().focus();
        fireEvent.click(release());
      });
      await answer(null);
      await settleMaybe(refused, 1000);
      expect(refused()).toBe(true);
      expect(release().hasAttribute("disabled")).toBe(false);
      expect(document.activeElement === release()).toBe(true);
    });
  });
}
