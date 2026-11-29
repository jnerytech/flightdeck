import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { unfoldAll } from "../unfold.ts";
import { settleMaybe, stays } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { external, hubOver } = await import("./hub-fixture.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: { actions: /^Actions of /, rename: "Rename", field: /^Name of / },
  "pt-BR": { actions: /^Ações de /, rename: "Renomear", field: /^Nome de / },
} as const;

/** A hub of two sessions in two folders whose host answers a meta write only when `release()` is called. */
async function slowHost(lang: "en" | "pt-BR") {
  const w = WORDS[lang];
  const { store, view, stateWith } = hubOver(lang, {
    externals: {
      "h1/a1": external("a1", "/work/api"),
      "h1/b1": external("b1", "/work/web"),
    },
  });
  const writes: string[] = [];
  const waiting: Array<() => void> = [];
  store.hostCommand = (async (
    _host: string,
    type: string,
    payload: { claudeSessionId: string },
  ) => {
    if (type !== "session.meta.set") return null;
    writes.push(payload.claudeSessionId);
    await new Promise<void>((resolve) => waiting.push(resolve));
    return {
      claudeSessionId: payload.claudeSessionId,
      name: "Mine",
      pinned: false,
      archived: false,
    };
  }) as never;
  render(<TContext.Provider value={store.i18n.t}>{view(stateWith({}))}</TContext.Provider>);
  await unfoldAll(act);
  expect(
    await settleMaybe(() => screen.queryAllByRole("button", { name: w.actions }).length === 2),
  ).toBe(true);
  const openRename = async (index: number) => {
    await act(async () => {
      fireEvent.pointerDown(
        screen.getAllByRole("button", { name: w.actions })[index] as HTMLElement,
        {
          button: 0,
          ctrlKey: false,
          pointerType: "mouse",
        },
      );
    });
    const item = screen.queryByRole("menuitem", { name: w.rename });
    expect(item).not.toBeNull();
    await act(async () => {
      fireEvent.click(item as HTMLElement);
    });
    expect(
      await settleMaybe(() => screen.queryByRole("textbox", { name: w.field }) !== null, 3000),
    ).toBe(true);
    return screen.getByRole("textbox", { name: w.field }) as HTMLInputElement;
  };
  const submit = (input: HTMLInputElement) =>
    act(async () => {
      fireEvent.change(input, { target: { value: "Mine" } });
      fireEvent.submit(input.closest("form") as HTMLFormElement);
    });
  const release = () =>
    act(async () => {
      for (const resolve of waiting.splice(0)) resolve();
    });
  return { w, writes, openRename, submit, release };
}

describe("a rename that waits for the host (#5045)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a second Save while the first is out sends nothing more`, async () => {
      const h = await slowHost(lang);
      const input = await h.openRename(0);
      await h.submit(input);
      await h.submit(input);
      await stays(() => h.writes.length === 1, 300);
      expect(h.writes.length, `writes: ${h.writes.join(",")}`).toBe(1);
      await h.release();
    });

    test(`${lang}: an answer for a form that was cancelled does not close the next one`, async () => {
      const h = await slowHost(lang);
      const first = await h.openRename(0);
      await h.submit(first);
      await act(async () => {
        fireEvent.keyDown(first, { key: "Escape" });
      });
      expect(
        await settleMaybe(() => screen.queryByRole("textbox", { name: h.w.field }) === null, 3000),
      ).toBe(true);
      await h.openRename(1);
      await h.release();
      await stays(() => screen.queryByRole("textbox", { name: h.w.field }) !== null, 400);
      expect(screen.queryByRole("textbox", { name: h.w.field }) !== null).toBe(true);
    });
  }
});
