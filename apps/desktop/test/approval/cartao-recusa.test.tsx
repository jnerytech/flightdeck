import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { settle } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ApprovalCard } = await import("../../src/features/permissions/approval-card.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

/** Issue #4754: an answer the host refused says why on the card, as the notification's row does (#4201). */
const WORDS = {
  en: {
    tool: "Bash request",
    approve: "Approve",
    deny: "Deny",
    why: "Reason (optional)",
    refused: "Not done: host offline",
  },
  "pt-BR": {
    tool: "Pedido de Bash",
    approve: "Aprovar",
    deny: "Negar",
    why: "Motivo (opcional)",
    refused: "Não feito: host offline",
  },
} as const;

/** A card whose answers the test settles one by one: `answer(value)` ends the oldest one on its way. */
function card(lang: "en" | "pt-BR") {
  const sent: Array<(value: unknown, fail?: Error) => void> = [];
  render(
    <TContext.Provider value={translator(lang)}>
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
        onRespond={() =>
          new Promise((resolve, reject) => {
            sent.push((value, fail) => (fail ? reject(fail) : resolve(value)));
          })
        }
      />
    </TContext.Provider>,
  );
  const w = WORDS[lang];
  const group = screen.getByRole("group", {
    name: w.tool === "Bash request" ? "Request for Bash" : w.tool,
  });
  const click = (name: string) =>
    act(async () => {
      fireEvent.click(within(group).getByRole("button", { name }));
    });
  const answer = (value: unknown, fail?: Error) =>
    act(async () => {
      sent.shift()?.(value, fail);
    });
  return { w, group, click, answer, alert: () => within(group).queryByRole("alert") };
}

describe.each(["en", "pt-BR"] as const)("approval-refused-answer (%s)", (lang) => {
  test("a refusal that comes back as a result says why on the card", async () => {
    const c = card(lang);
    await c.click(c.w.approve);
    await c.answer({ ok: false, reason: "host offline" });
    expect(c.alert()?.textContent).toBe(c.w.refused);
  });

  test("a refusal that is thrown says why on the card", async () => {
    const c = card(lang);
    await c.click(c.w.approve);
    await c.answer(undefined, new Error("host offline"));
    expect(c.alert()?.textContent).toBe(c.w.refused);
  });

  test("a refused denial says why, and the reason typed stays", async () => {
    const c = card(lang);
    await c.click(c.w.deny);
    await act(async () => {
      fireEvent.change(within(c.group).getByLabelText(c.w.why), { target: { value: "not now" } });
    });
    const confirm = within(c.group)
      .getAllByRole("button", { name: c.w.deny })
      .at(-1) as HTMLElement;
    await act(async () => {
      fireEvent.click(confirm);
    });
    await c.answer({ ok: false, reason: "host offline" });
    expect(c.alert()?.textContent).toBe(c.w.refused);
    expect((within(c.group).getByLabelText(c.w.why) as HTMLInputElement).value).toBe("not now");
  });

  test("the next try clears the refusal, and an answer that took leaves none", async () => {
    const c = card(lang);
    await c.click(c.w.approve);
    await c.answer({ ok: false, reason: "host offline" });
    await c.click(c.w.approve);
    expect(c.alert()).toBeNull();
    await c.answer({ ok: true });
    await settle(
      () =>
        within(c.group).queryByRole("button", { name: c.w.approve })?.hasAttribute("disabled") ===
        false,
    );
    expect(c.alert()).toBeNull();
  });
});
