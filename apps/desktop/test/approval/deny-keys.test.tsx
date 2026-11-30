import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ApprovalCard } = await import("../../src/features/permissions/approval-card.tsx");

afterEach(cleanup);

/** Issue #4905: the deny reason is reached and left from the keyboard, and closing it gives the card its focus back. */
const WORDS = {
  en: { why: "Reason (optional)", cancel: "Cancel" },
  "pt-BR": { why: "Motivo (opcional)", cancel: "Cancelar" },
} as const;

function card(lang: "en" | "pt-BR", hang = false) {
  const sent: unknown[][] = [];
  render(
    <ApprovalCard
      request={{
        requestId: "r1",
        toolName: "Bash",
        input: { command: "npm test" },
        cwd: "/repo",
        createdAt: null,
      }}
      t={translator(lang)}
      nowMs={0}
      onRespond={(...args) => {
        sent.push(args);
        return hang ? new Promise(() => {}) : undefined;
      }}
    />,
  );
  const root = document.querySelector<HTMLElement>("[data-slot=approval-card]") as HTMLElement;
  const w = WORDS[lang];
  const press = (target: Element, key: string) =>
    act(async () => {
      fireEvent.keyDown(target, { key });
    });
  const openReason = async () => {
    root.focus();
    await press(root, "n");
    return screen.getByLabelText(w.why) as HTMLInputElement;
  };
  const reasonField = () => screen.queryByLabelText(w.why);
  return { w, root, sent, press, openReason, reasonField };
}

describe.each(["en", "pt-BR"] as const)("approval-deny-keys (%s)", (lang) => {
  test("Enter in the reason field denies with the reason typed", async () => {
    const { sent, press, openReason } = card(lang);
    const field = await openReason();
    await act(async () => {
      fireEvent.change(field, { target: { value: "too risky" } });
    });
    await press(field, "Enter");
    expect(sent).toEqual([["deny", "too risky"]]);
  });

  test("Esc in the reason field closes it and the card has the focus", async () => {
    const { root, press, openReason, reasonField } = card(lang);
    const field = await openReason();
    await press(field, "Escape");
    expect({ closed: reasonField() === null, onCard: document.activeElement === root }).toEqual({
      closed: true,
      onCard: true,
    });
  });

  test("Cancel closes the reason field and the card has the focus", async () => {
    const { w, root, openReason, reasonField } = card(lang);
    await openReason();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: w.cancel }));
    });
    expect({ closed: reasonField() === null, onCard: document.activeElement === root }).toEqual({
      closed: true,
      onCard: true,
    });
  });

  test("Esc that cancels an IME composition leaves the reason field open", async () => {
    const { openReason, reasonField } = card(lang);
    const field = await openReason();
    await act(async () => {
      fireEvent.keyDown(field, { key: "Escape", isComposing: true });
    });
    expect(reasonField() !== null).toBe(true);
  });

  test("Esc that commits a composition (keyCode 229) leaves the reason field open (#5269)", async () => {
    const { openReason, reasonField } = card(lang);
    const field = await openReason();
    await act(async () => {
      fireEvent.keyDown(field, { key: "Escape", keyCode: 229 });
    });
    expect(reasonField() !== null).toBe(true);
  });

  test("Esc while the denial is on its way leaves the reason field open", async () => {
    const { press, openReason, reasonField } = card(lang, true);
    const field = await openReason();
    await press(field, "Enter");
    await press(field, "Escape");
    expect(reasonField() !== null).toBe(true);
  });
});
