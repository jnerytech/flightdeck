import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe, stays } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(() => cleanup());

/**
 * Needs you by keyboard (#4802 scroll, #4803 Enter, #4804 focus of a row that goes): J and K move a cursor over the rows, Enter opens the
 * row under it, and Tab reaches the rows themselves. The cursor keeps in view, the Enter of a
 * focused button is that button's, and a focused row that leaves does not drop the focus on the body.
 */
const request = (id: string) => ({
  requestId: id,
  toolName: "Bash",
  input: { command: `echo ${id}` },
  createdAt: "2026-11-04T13:00:00Z",
});
const hostWith = (pending: string[], status = "online") => ({
  id: "h",
  name: "alfa",
  status,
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

type Patch = { hosts?: object[]; loopAlerts?: object[] };

async function mount(lang: "en" | "pt-BR", patch: Patch) {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  render(<App store={store} />);
  const update = (p: Patch) =>
    act(async () => (store as unknown as { update(p: object): void }).update(p));
  await act(async () => {
    store.router.push({ name: "needs-you" });
  });
  await update(patch);
  return { update, t: translator(lang) };
}

const heading = () => document.querySelector<HTMLElement>("main h1");
const rowOf = (text: string) =>
  [...document.querySelectorAll<HTMLElement>("main li button")].find((b) =>
    b.textContent?.includes(text),
  );
const press = (key: string, target: Element | Window = window) =>
  act(async () => {
    fireEvent.keyDown(target, { key });
  });

describe.each(["en", "pt-BR"] as const)("needs-you-keyboard (%s)", (lang) => {
  test("J moves the cursor row into view, as a list taller than its box needs", async () => {
    const seen: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this);
    };
    try {
      await mount(lang, { hosts: [hostWith(["r1", "r2", "r3"])] });
      await press("j");
      await press("j");
      await press("j");
      const active = document.querySelector("main li button[data-active='true']");
      expect({
        activeIsLast: active?.textContent?.includes("echo r3"),
        scrolledToIt: seen.includes(active as Element),
      }).toEqual({ activeIsLast: true, scrolledToIt: true });
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  test("Enter on a row the person tabbed to opens that row only, not the one under the cursor", async () => {
    const { t } = await mount(lang, { hosts: [hostWith(["r1"])], loopAlerts: [LOOP] });
    await press("j");
    expect(document.querySelector("main li button[data-active='true']")?.textContent).toContain(
      "ana",
    );
    const own = rowOf("echo r1") as HTMLElement;
    own.focus();
    await press("Enter", own);
    const opened = [...document.querySelectorAll("main button")].some(
      (b) => b.textContent === t("needsYou.release"),
    );
    expect(opened).toBe(false);
  });

  test("a focused row that goes hands the focus to the row now in its place", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1", "r2", "r3"])] });
    (rowOf("echo r2") as HTMLElement).focus();
    await update({ hosts: [hostWith(["r1", "r3"])] });
    const landed = await settleMaybe(() => document.activeElement === rowOf("echo r3"), 1000);
    expect({ onNext: landed, onBody: document.activeElement === document.body }).toEqual({
      onNext: true,
      onBody: false,
    });
  });

  test("the last focused row going gives the focus to the page heading", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1"])] });
    (rowOf("echo r1") as HTMLElement).focus();
    await update({ hosts: [hostWith([])] });
    const landed = await settleMaybe(() => document.activeElement === heading(), 1000);
    expect({ onHeading: landed, onBody: document.activeElement === document.body }).toEqual({
      onHeading: true,
      onBody: false,
    });
  });

  test("a focus the person moved off the list stays where it is when a row goes", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1", "r2"])] });
    (rowOf("echo r1") as HTMLElement).focus();
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    elsewhere.focus();
    await update({ hosts: [hostWith(["r2"])] });
    try {
      await stays(() => document.activeElement === elsewhere, 300, "the focus stays put");
    } finally {
      elsewhere.remove();
    }
  });

  test("a host going offline keeps its rows and the focus on the row", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1", "r2"])] });
    const row = rowOf("echo r1") as HTMLElement;
    row.focus();
    await update({ hosts: [hostWith(["r1", "r2"], "offline")] });
    await stays(
      () => document.activeElement === rowOf("echo r1") && rowOf("echo r2") !== undefined,
      300,
      "the row and its focus stay",
    );
  });
});
