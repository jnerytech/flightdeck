import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { SessionView } = await import("../../src/features/sessions/session-view.tsx");
const { emptySession } = await import("../../src/features/sessions/domain/session-state.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

setDefaultTimeout(20_000);
afterEach(cleanup);

// Issue #4906: a model or an effort the host refuses stayed on the chip, which then named what the
// session does not run. The pick goes back to what was shown before, as the Mode chip's does (#935).
type Lang = "en" | "pt-BR";
const WORDS = {
  en: {
    chip: /^Model:/,
    base: "Model: Opus 5.5",
    sonnet: /^Sonnet/,
    effortMenu: "Effort",
    high: /^High/,
    select: "Model",
  },
  "pt-BR": {
    chip: /^Modelo:/,
    base: "Modelo: Opus 5.5",
    sonnet: /^Sonnet/,
    effortMenu: "Esforço",
    high: /^Alto/,
    select: "Modelo",
  },
} as const;

/** The open session whose host refuses every model and effort change. */
function view(lang: Lang, runtime: "claude" | "opencode" = "claude") {
  const asked: string[] = [];
  render(
    <TContext.Provider value={translator(lang)}>
      <SessionView
        title="refactor"
        t={translator(lang)}
        session={{ ...emptySession(), status: "idle", model: "claude-opus-5-5" }}
        actions={{
          send: async () => {},
          interrupt: async () => {},
          close: async () => {},
          resume: async () => {},
          respond: async () => {},
          setMode: async () => {},
          setModel: async (value) => {
            asked.push(`model:${value}`);
            return false;
          },
          setEffort: async (level) => {
            asked.push(`effort:${level}`);
            return false;
          },
        }}
        settings
        effort
        runtime={runtime}
        {...(runtime === "opencode" ? { models: ["anthropic/claude-sonnet-5-5"] } : {})}
      />
    </TContext.Provider>,
  );
  return asked;
}

/** A Radix menu opens on pointer down. */
const press = async (el: HTMLElement | null) => {
  expect(el).not.toBeNull();
  await act(async () => {
    fireEvent.pointerDown(el as HTMLElement, { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(el as HTMLElement);
  });
};

describe("a model or an effort the host refused goes back on the chip (#4906)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];

    test(`${lang}: a refused model leaves the chip on the model the session runs`, async () => {
      const asked = view(lang);
      await press(screen.queryByRole("button", { name: w.chip }));
      await act(async () => {
        fireEvent.click(screen.getByRole("menuitemradio", { name: w.sonnet }));
      });
      expect(asked).toEqual(["model:sonnet"]);
      expect(
        await settleMaybe(
          () =>
            screen.queryByRole("button", { name: w.chip })?.getAttribute("aria-label") === w.base,
        ),
      ).toBe(true);
    });

    test(`${lang}: a refused effort leaves the chip with no effort`, async () => {
      const asked = view(lang);
      await press(screen.queryByRole("button", { name: w.chip }));
      await press(screen.queryByRole("menuitem", { name: w.effortMenu }));
      await act(async () => {
        fireEvent.click(screen.getByRole("menuitemradio", { name: w.high }));
      });
      expect(asked).toEqual(["effort:high"]);
      expect(
        await settleMaybe(
          () =>
            screen.queryByRole("button", { name: w.chip })?.getAttribute("aria-label") === w.base,
        ),
      ).toBe(true);
    });

    test(`${lang}: an OpenCode model the host refused goes back to the default`, async () => {
      const asked = view(lang, "opencode");
      const select = screen.getByLabelText(w.select) as HTMLSelectElement;
      await act(async () => {
        fireEvent.change(select, { target: { value: "anthropic/claude-sonnet-5-5" } });
      });
      expect(asked).toEqual(["model:anthropic/claude-sonnet-5-5"]);
      expect(await settleMaybe(() => select.value === "")).toBe(true);
    });
  }
});
