import { afterEach, describe, expect, test } from "bun:test";
import type { Card } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe, stays } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { CardHours } = await import("../../src/features/roi/card-hours.tsx");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

/** The card's hours field with a second field beside it, and a host whose answer the test holds back. */
function mount(language: "en" | "pt-BR", refuse = false) {
  const store = new AppStore(memoryPlatform(false, language).platform);
  const t = store.i18n.t;
  let answer = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  store.hostCommand = (async () => {
    await held;
    return refuse ? null : {};
  }) as never;
  const harness = (hours: number | null) => (
    <TContext.Provider value={t}>
      <CardHours store={store} hostId="h" card={{ id: "c1", estimateHours: hours } as Card} />
      <input aria-label="elsewhere" />
    </TContext.Provider>
  );
  const view = render(harness(null));
  return {
    t,
    /** The host took the hours: its answer comes, and then the card carries them. */
    async host(hours: number) {
      await act(async () => answer());
      view.rerender(harness(refuse ? null : hours));
    },
  };
}

const onField = (label: string) => document.activeElement === screen.queryByLabelText(label);

describe.each(["en", "pt-BR"] as const)(
  "hours-focus-ui: Save hours gives the keyboard back to the field (#5088, %s)",
  (language) => {
    test("after Save the hours field has the focus", async () => {
      const { t, host } = mount(language);
      const field = screen.queryByLabelText(t("roiUi.cardHours")) as HTMLInputElement;
      await act(async () => {
        fireEvent.change(field, { target: { value: "3" } });
      });
      const save = screen.queryByRole("button", { name: t("roiUi.cardHoursSave") });
      expect(save).not.toBeNull();
      await act(async () => {
        (save as HTMLElement).focus();
        fireEvent.click(save as HTMLElement);
      });
      await host(3);
      expect(await settleMaybe(() => onField(t("roiUi.cardHours")))).toBe(true);
    });

    test("a person who moved on while the save ran keeps the focus where it went", async () => {
      const { t, host } = mount(language);
      const field = screen.queryByLabelText(t("roiUi.cardHours")) as HTMLInputElement;
      await act(async () => {
        fireEvent.change(field, { target: { value: "3" } });
      });
      const save = screen.queryByRole("button", { name: t("roiUi.cardHoursSave") });
      expect(save).not.toBeNull();
      await act(async () => {
        (save as HTMLElement).focus();
        fireEvent.click(save as HTMLElement);
        (screen.queryByLabelText("elsewhere") as HTMLElement).focus();
      });
      await host(3);
      expect(await settleMaybe(() => onField("elsewhere"))).toBe(true);
    });

    test("a save the host refuses keeps the text and leaves the field without the focus", async () => {
      const { t, host } = mount(language, true);
      const field = screen.queryByLabelText(t("roiUi.cardHours")) as HTMLInputElement;
      await act(async () => {
        fireEvent.change(field, { target: { value: "3" } });
      });
      const save = screen.queryByRole("button", { name: t("roiUi.cardHoursSave") });
      expect(save).not.toBeNull();
      await act(async () => {
        (save as HTMLElement).focus();
        fireEvent.click(save as HTMLElement);
      });
      await host(3);
      await stays(() => !onField(t("roiUi.cardHours")));
      expect(field.value).toBe("3");
      expect(onField(t("roiUi.cardHours"))).toBe(false);
    });
  },
);
