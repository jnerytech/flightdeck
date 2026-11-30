import { afterEach, describe, expect, test } from "bun:test";
import type { Card } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { CardDeps } = await import("../../src/features/board/card-deps.tsx");

afterEach(cleanup);

const base = {
  projectId: "p",
  column: "backlog",
  arenaOf: null,
  blocking: [],
  waitingOn: [],
  unblockWhen: "done",
  autoStart: null,
  unblockedAt: null,
  position: 1,
} as unknown as Card;
const other = (id: string, title: string) =>
  ({ ...base, id, title, blockedBy: [], waitingOn: [] }) as Card;
const card = (blockedBy: string[]) =>
  ({ ...base, id: "c1", title: "Main", blockedBy, waitingOn: blockedBy }) as Card;
const A = other("a", "Alpha");
const X = other("x", "Xray");

/** The dependencies of card c1 and a second field beside them; the host's answer is held back. */
function mount(language: "en" | "pt-BR", blockedBy: string[], refuse = false) {
  const t = translator(language);
  let answer = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const store = {
    hostCommand: async () => {
      await held;
      return refuse ? null : {};
    },
  };
  const harness = (list: string[]) => (
    <TContext.Provider value={t}>
      <CardDeps
        store={store as never}
        hostId="h"
        card={card(list)}
        cards={[card(list), A, X]}
        workflows={[]}
      />
      <input aria-label="elsewhere" />
    </TContext.Provider>
  );
  const view = render(harness(blockedBy));
  return {
    t,
    /** The host answers; a taken change then reaches the card. */
    async host(next: string[]) {
      await act(async () => answer());
      view.rerender(harness(next));
    },
  };
}

const picker = (t: ReturnType<typeof translator>) => screen.queryByLabelText(t("deps.addLabel"));
const onPicker = (t: ReturnType<typeof translator>) => {
  const select = picker(t);
  return select !== null && document.activeElement === select;
};

describe.each(["en", "pt-BR"] as const)(
  "card-deps-focus-ui: the blockers keep the keyboard (#5089, %s)",
  (language) => {
    test("after Add the picker has the focus", async () => {
      const { t, host } = mount(language, []);
      await act(async () => {
        fireEvent.change(picker(t) as HTMLElement, { target: { value: "x" } });
      });
      const add = screen.queryByRole("button", { name: t("deps.add") });
      expect(add).not.toBeNull();
      await act(async () => {
        (add as HTMLElement).focus();
        fireEvent.click(add as HTMLElement);
      });
      await host(["x"]);
      expect(await settleMaybe(() => onPicker(t))).toBe(true);
    });

    test("after removing a blocker the picker has the focus, not the page body", async () => {
      const { t, host } = mount(language, ["a"]);
      const remove = screen.queryByRole("button", { name: t("deps.remove", { title: "Alpha" }) });
      expect(remove).not.toBeNull();
      await act(async () => {
        (remove as HTMLElement).focus();
        fireEvent.click(remove as HTMLElement);
      });
      await host([]);
      expect(await settleMaybe(() => onPicker(t))).toBe(true);
    });

    test("a person who moved on while the change ran keeps the focus where it went", async () => {
      const { t, host } = mount(language, ["a"]);
      const remove = screen.queryByRole("button", { name: t("deps.remove", { title: "Alpha" }) });
      expect(remove).not.toBeNull();
      await act(async () => {
        (remove as HTMLElement).focus();
        fireEvent.click(remove as HTMLElement);
        (screen.queryByLabelText("elsewhere") as HTMLElement).focus();
      });
      await host([]);
      expect(
        await settleMaybe(() => document.activeElement === screen.queryByLabelText("elsewhere")),
      ).toBe(true);
    });
  },
);
