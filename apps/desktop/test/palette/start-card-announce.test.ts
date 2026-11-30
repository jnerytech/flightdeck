import { describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { settle, settleMaybe, stays } from "../wait.ts";

registerDom();
const { runPaletteTarget } = await import("../../src/app/run-palette-target.ts");
const { translator } = await import("../../src/i18n/index.ts");
type Store = Parameters<typeof runPaletteTarget>[0];

const CARD = { id: "c1", projectId: "p1", title: "Cart screen" };

/** A store whose `card.start` the host accepts (an answer) or refuses (null), writing down what was said. */
function setup(lang: "en" | "pt-BR", accepted: boolean) {
  const said: string[] = [];
  const sent: Array<{ type: string; noRetry: boolean }> = [];
  const store = {
    hostCommand: (_host: string, type: string, _payload: unknown, options?: unknown) => {
      sent.push({ type, noRetry: (options as { retry?: boolean } | undefined)?.retry === false });
      return Promise.resolve(accepted ? {} : null);
    },
    success: (text: string) => void said.push(text),
    i18n: { t: translator(lang) },
    getState: () => ({ cards: { "h1/c1": CARD }, projects: {} }),
  } as unknown as Store;
  const ui = {
    lang,
    go: () => {},
    showHelp: () => {},
    askStart: (_card: unknown, _contracts: unknown, go: () => void) => go(),
    guardLive: (_host: string, _id: string | null, go: () => void) => go(),
  };
  const start = () =>
    runPaletteTarget(store, { kind: "start-card", hostId: "h1", cardId: "c1" }, ui);
  return { said, sent, start };
}

describe.each([
  ["en", "Card started: Cart screen"],
  ["pt-BR", "Card iniciado: Cart screen"],
] as const)("the palette's Start row says when a start is accepted (#5459) in %s", (lang, text) => {
  test("an accepted start is said, once", async () => {
    const w = setup(lang, true);
    w.start();
    await settleMaybe(() => w.said.length > 0, 500);
    await stays(() => w.said.length <= 1, 100);
    expect(w.said).toEqual([text]);
  });

  test("a refused start says nothing of its own, and the banner has no Retry that starts it unseen", async () => {
    const w = setup(lang, false);
    w.start();
    await settle(() => w.sent.length === 1);
    await stays(() => w.said.length === 0, 100);
    expect(w.said).toEqual([]);
    expect(w.sent).toEqual([{ type: "card.start", noRetry: true }]);
  });
});
