import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(() => cleanup());

/**
 * Needs you, an answer the host refuses: the request still waits, so its row stays, its card says
 * why and keeps the focus the person had, and the card still waits (it is not marked answered).
 */
const host = {
  id: "h",
  name: "alfa",
  status: "online",
  sessions: [
    {
      id: "s1",
      name: "Backend tests",
      cwd: "/p",
      status: "idle",
      pendingPermissions: [
        {
          requestId: "r1",
          toolName: "Bash",
          input: { command: "echo r1" },
          createdAt: "2026-11-04T13:00:00Z",
        },
      ],
    },
  ],
};

async function mount(lang: "en" | "pt-BR", refusal: { ok: false; reason: string } | Error) {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  const asked: string[] = [];
  store.respondTo = (async (_host: string, id: string) => {
    asked.push(id);
    // A browser blurs the Approve button as it turns disabled; happy-dom does not.
    (document.activeElement as HTMLElement | null)?.blur();
    if (refusal instanceof Error) throw refusal;
    return refusal;
  }) as never;
  render(<App store={store} />);
  await act(async () => {
    store.router.push({ name: "needs-you" });
  });
  await act(async () =>
    (store as unknown as { update(p: object): void }).update({ hosts: [host] }),
  );
  return { store, asked };
}

const card = () => document.querySelector<HTMLElement>("[data-slot='approval-card']");
const rows = () =>
  [...document.querySelectorAll<HTMLElement>("main li button")].map((b) => b.textContent ?? "");
const alertText = () => card()?.querySelector("[role='alert']")?.textContent ?? "";

describe.each(["en", "pt-BR"] as const)("needs-you-refused-answer (%s)", (lang) => {
  test("an answer the host refuses keeps the row, says why on the card and gives the focus back to it", async () => {
    const { asked } = await mount(lang, { ok: false, reason: "host busy" });
    const t = translator(lang);
    const row = [...document.querySelectorAll<HTMLElement>("main li button")].find((b) =>
      b.textContent?.includes("echo r1"),
    ) as HTMLElement;
    await act(async () => fireEvent.click(row));
    await settle(() => card() === document.activeElement, 3000, "the chosen card is focused");
    const approve = [...(card()?.querySelectorAll<HTMLElement>("button") ?? [])].find(
      (b) => b.textContent === t("approval.approve"),
    ) as HTMLElement;
    approve.focus();
    await act(async () => fireEvent.click(approve));
    await settle(() => asked.length === 1, 3000, "the answer reached the store");
    const said = await settleMaybe(
      () => alertText().includes(t("approval.notDone", { reason: "host busy" })),
      1000,
    );
    const back = await settleMaybe(() => card() === document.activeElement, 1000);
    expect({
      said,
      back,
      state: card()?.getAttribute("data-state"),
      rows: rows().length,
    }).toEqual({ said: true, back: true, state: "waiting", rows: 1 });
  });

  test("an answer that throws says why the same way", async () => {
    const { asked } = await mount(lang, new Error("host busy"));
    const row = [...document.querySelectorAll<HTMLElement>("main li button")].find((b) =>
      b.textContent?.includes("echo r1"),
    ) as HTMLElement;
    await act(async () => fireEvent.click(row));
    await settle(() => card() === document.activeElement, 3000, "the chosen card is focused");
    await act(async () => fireEvent.keyDown(card() as HTMLElement, { key: "a" }));
    await settle(() => asked.length === 1, 3000, "the answer reached the store");
    const said = await settleMaybe(
      () => alertText().includes(translator(lang)("approval.notDone", { reason: "host busy" })),
      1000,
    );
    expect({ said, state: card()?.getAttribute("data-state"), rows: rows().length }).toEqual({
      said: true,
      state: "waiting",
      rows: 1,
    });
  });
});
