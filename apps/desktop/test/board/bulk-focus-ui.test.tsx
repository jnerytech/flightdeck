import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { settleMaybe } from "../wait.ts";
import {
  act,
  bar,
  button,
  cleanup,
  click,
  ctrl,
  dialog,
  focusAt,
  ready,
  selected,
  setup,
  titleOf,
} from "./bulk-ui-setup.tsx";

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * Issue #5143: a run of Start N asks the host one card at a time, so it takes a while. When it ends
 * the board takes the focus only if it is lost; a focus the person put on another card stays there.
 */
const WORDS = { en: "Start 2", "pt-BR": "Iniciar 2" } as const;

const boardEl = () => document.querySelector("[data-slot='board-columns']");

/** A board whose host holds card.start until `release` is called, with cards A and B selected. */
async function running(language: "en" | "pt-BR") {
  const rig = setup({ language });
  await ready();
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const inner = rig.store.hostRequest.bind(rig.store);
  rig.store.hostRequest = (async (host: string, type: string, payload: unknown) => {
    if (type === "card.start") await gate;
    return inner(host as never, type as never, payload as never);
  }) as never;
  await ctrl("A", "B");
  await click(button(bar(language === "en" ? "Selection" : "Seleção"), WORDS[language]));
  await settleMaybe(() => dialog() !== null);
  await click(button(dialog(), WORDS[language]));
  // The confirm gives the focus back to the board from a timer once it is gone. A test that moves the focus
  // before that lands has it taken away again, so the run starts from the board holding it.
  await settleMaybe(() => dialog() === null && document.activeElement === boardEl());
  expect(document.activeElement === boardEl()).toBe(true);
  return { release: () => act(async () => release()), restore: rig.restore };
}

describe.each(["en", "pt-BR"] as const)("board-bulk-focus-ui (%s)", (language) => {
  test("a focus the person moved to another card stays there when the run ends", async () => {
    const { release, restore } = await running(language);
    titleOf("C")?.focus();
    expect(focusAt().card).toBe("C");
    await release();
    await settleMaybe(() => selected().length === 0);
    expect([selected().length, focusAt().card]).toEqual([0, "C"]);
    restore();
  });

  test("a focus that was lost still lands on the board when the run ends", async () => {
    const { release, restore } = await running(language);
    (document.activeElement as HTMLElement | null)?.blur();
    await release();
    await settleMaybe(() => selected().length === 0);
    const onBoard =
      document.activeElement === document.querySelector("[data-slot='board-columns']");
    expect([selected().length, onBoard]).toEqual([0, true]);
    restore();
  });

  test("a focus on Clear selection, which goes with the selection, lands on the board", async () => {
    const { release, restore } = await running(language);
    const name = language === "en" ? "Clear selection" : "Limpar seleção";
    button(bar(language === "en" ? "Selection" : "Seleção"), name).focus();
    await release();
    await settleMaybe(() => selected().length === 0);
    const onBoard =
      document.activeElement === document.querySelector("[data-slot='board-columns']");
    expect([selected().length, onBoard]).toEqual([0, true]);
    restore();
  });
});
