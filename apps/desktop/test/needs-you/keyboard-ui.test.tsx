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
  const change = (p: Patch) => (store as unknown as { update(p: object): void }).update(p);
  return { update, change, t: translator(lang) };
}

const heading = () => document.querySelector<HTMLElement>("main h1");
const rowOf = (text: string) =>
  [...document.querySelectorAll<HTMLElement>("main li button")].find((b) =>
    b.textContent?.includes(text),
  );
const focusOn = (el: Element | null | undefined) => document.activeElement === el;
/** Where the focus is, in words: a failed run says "the page body" instead of dumping a node. */
const where = (expected: Element | null | undefined, name: string) => {
  if (focusOn(expected)) return name;
  return document.activeElement === document.body ? "the page body" : "somewhere else";
};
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

  test("Tab to a row moves the cursor to it, and Enter on it opens that row, once", async () => {
    const { t } = await mount(lang, { hosts: [hostWith(["r1"])], loopAlerts: [LOOP] });
    await press("j");
    const own = rowOf("echo r1") as HTMLElement;
    await act(async () => own.focus());
    const cursorOn = document.querySelector("main li button[data-active='true']")?.textContent;
    expect(cursorOn).toContain("echo r1");
    let native = true;
    await act(async () => {
      native = fireEvent.keyDown(own, { key: "Enter" });
    });
    // The browser clicks a button on Enter unless the page took the key.
    if (native) await act(async () => fireEvent.click(own));
    const releaseShown = [...document.querySelectorAll("main button")].some(
      (b) => b.textContent === t("needsYou.release"),
    );
    const cardShown = document.querySelector("[data-slot='approval-card']") !== null;
    expect({ releaseShown, cardShown }).toEqual({ releaseShown: false, cardShown: true });
  });

  test("Enter on a button of the detail pane is that button's, not the cursor row's", async () => {
    const { t } = await mount(lang, { hosts: [hostWith(["r1"])], loopAlerts: [LOOP] });
    await act(async () => fireEvent.click(rowOf("ana") as HTMLElement));
    await press("j");
    const release = [...document.querySelectorAll<HTMLElement>("main button")].find(
      (b) => b.textContent === t("needsYou.release"),
    ) as HTMLElement;
    release.focus();
    let native = false;
    await act(async () => {
      native = fireEvent.keyDown(release, { key: "Enter" });
    });
    const cardShown = document.querySelector("[data-slot='approval-card']") !== null;
    expect({ native, cardShown }).toEqual({ native: true, cardShown: false });
  });

  test("a focused row that goes hands the focus to the row now in its place", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1", "r2", "r3"])] });
    (rowOf("echo r2") as HTMLElement).focus();
    await update({ hosts: [hostWith(["r1", "r3"])] });
    await settleMaybe(() => focusOn(rowOf("echo r3")), 1000);
    expect(where(rowOf("echo r3"), "the next row")).toBe("the next row");
  });

  test("the last focused row going gives the focus to the page heading", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1"])] });
    (rowOf("echo r1") as HTMLElement).focus();
    await update({ hosts: [hostWith([])] });
    await settleMaybe(() => focusOn(heading()), 1000);
    expect(where(heading(), "the heading")).toBe("the heading");
  });

  test("a focused row that goes hands the focus on even when the browser blurs it as it leaves", async () => {
    const { change } = await mount(lang, { hosts: [hostWith(["r1", "r2", "r3"])] });
    const own = rowOf("echo r2") as HTMLElement;
    await act(async () => own.focus());
    // Chromium fires the blur as the row is removed: both happen before any microtask runs.
    act(() => {
      fireEvent.focusOut(own);
      change({ hosts: [hostWith(["r1", "r3"])] });
    });
    await settleMaybe(() => focusOn(rowOf("echo r3")), 1000);
    expect(where(rowOf("echo r3"), "the next row")).toBe("the next row");
  });

  test("J then Enter with a request chosen opens the row under the cursor", async () => {
    await mount(lang, { hosts: [hostWith(["r1", "r2"])] });
    await act(async () => fireEvent.click(rowOf("echo r1") as HTMLElement));
    await press("j");
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? window, { key: "Enter" });
    });
    expect(rowOf("echo r2")?.getAttribute("aria-pressed")).toBe("true");
  });

  test("J on a row the person tabbed to moves the focus along with the cursor", async () => {
    await mount(lang, { hosts: [hostWith(["r1", "r2"])] });
    const own = rowOf("echo r1") as HTMLElement;
    await act(async () => own.focus());
    await press("j", own);
    expect(where(rowOf("echo r2"), "the next row")).toBe("the next row");
  });

  test("the hand-over keeps its place when the rows above the focused one went first", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1", "r2", "r3", "r4", "r5"])] });
    await act(async () => (rowOf("echo r3") as HTMLElement).focus());
    await update({ hosts: [hostWith(["r3", "r4", "r5"])] });
    await update({ hosts: [hostWith(["r4", "r5"])] });
    await settleMaybe(() => focusOn(rowOf("echo r4")), 1000);
    expect(where(rowOf("echo r4"), "the row in its place")).toBe("the row in its place");
  });

  test("the window losing focus does not drop the hand-over of the focused row", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1", "r2", "r3"])] });
    const own = rowOf("echo r2") as HTMLElement;
    await act(async () => own.focus());
    document.hasFocus = () => false;
    try {
      await act(async () => fireEvent.blur(own));
      await update({ hosts: [hostWith(["r1", "r3"])] });
      await settleMaybe(() => focusOn(rowOf("echo r3")), 1000);
      expect(where(rowOf("echo r3"), "the next row")).toBe("the next row");
    } finally {
      // Drop the own property: the prototype's hasFocus is the real one.
      delete (document as { hasFocus?: unknown }).hasFocus;
    }
  });

  test("a focus the person dropped on the page body stays there when a row goes", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1", "r2"])] });
    const own = rowOf("echo r1") as HTMLElement;
    await act(async () => own.focus());
    await act(async () => own.blur());
    await update({ hosts: [hostWith(["r2"])] });
    await stays(() => document.activeElement === document.body, 300, "the focus stays on the body");
  });

  test("Enter on a focused row opens that row after the rows above it went", async () => {
    const { update } = await mount(lang, { hosts: [hostWith(["r1", "r2", "r3", "r4"])] });
    const own = rowOf("echo r3") as HTMLElement;
    await act(async () => own.focus());
    await update({ hosts: [hostWith(["r2", "r3", "r4"])] });
    await act(async () => {
      fireEvent.keyDown(rowOf("echo r3") as HTMLElement, { key: "Enter" });
    });
    expect(rowOf("echo r3")?.getAttribute("aria-pressed")).toBe("true");
  });

  test("Enter on a tab, switch or option of the detail pane is that control's", async () => {
    await mount(lang, { hosts: [hostWith(["r1"])] });
    await press("j");
    const other = document.createElement("div");
    other.setAttribute("role", "switch");
    other.tabIndex = 0;
    document.body.append(other);
    try {
      await act(async () => {
        fireEvent.keyDown(other, { key: "Enter" });
      });
      expect(rowOf("echo r1")?.getAttribute("aria-pressed")).toBe("false");
    } finally {
      other.remove();
    }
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
