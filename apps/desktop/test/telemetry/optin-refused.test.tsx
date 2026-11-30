import { afterEach, describe, expect, test } from "bun:test";
import type { TelemetryOptInStatus } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { TelemetrySection } = await import("../../src/features/telemetry/telemetry-section.tsx");

afterEach(cleanup);

/** Issue #5225: a refused status read says why inside the row, with its own Try again, and raises no banner. */
const installed: TelemetryOptInStatus = {
  status: "installed",
  settingsPath: "/home/x/.claude/settings.json",
  receiverUrl: null,
  conflicts: [],
};

const LANGS = [
  { lang: "en", retry: "Try again", installed: "Installed" },
  { lang: "pt-BR", retry: "Tentar de novo", installed: "Instalada" },
] as const;

type Answer =
  | { ok: true; data: TelemetryOptInStatus }
  | { ok: false; code: string; message: string };
const REFUSED: Answer = { ok: false, code: "bad_thing", message: "No room left" };

/** The host refuses the status once per entry of `answers`; the last answer repeats. Reads through the banner-free request. */
function mount(lang: "en" | "pt-BR", answers: Answer[]) {
  const banner: string[] = [];
  const store = {
    hostRequest: async (_host: string, type: string) => {
      expect(type).toBe("telemetry.status");
      return answers.length > 1 ? answers.shift() : answers[0];
    },
    // A read through this call raises a banner of its own: the row must not use it for its status.
    hostCommand: async (_host: string, type: string) => {
      banner.push(type);
      return null;
    },
  } as never;
  render(
    <TContext.Provider value={translator(lang)}>
      <TelemetrySection store={store} hostId="h1" />
    </TContext.Provider>,
  );
  return { banner };
}

const alerts = () => screen.queryAllByRole("alert");
const press = (name: string) =>
  act(async () => {
    const found = screen.queryByRole("button", { name });
    expect(found).not.toBeNull();
    fireEvent.click(found as HTMLElement);
  });

for (const w of LANGS) {
  describe(`TelemetrySection, a refused status read (${w.lang})`, () => {
    test("one alert in the row holds the host's reason and Try again, and the row raises no banner", async () => {
      const { banner } = mount(w.lang, [REFUSED]);
      await settle(() => alerts().length > 0);
      expect(alerts().length).toBe(1);
      expect(alerts()[0]?.textContent?.includes("No room left")).toBe(true);
      expect(
        within(alerts()[0] as HTMLElement).queryByRole("button", { name: w.retry }),
      ).not.toBeNull();
      expect(banner).toEqual([]);
    });

    test("Try again that is answered shows the status, leaves no alert and keeps the focus inside the row", async () => {
      mount(w.lang, [REFUSED, { ok: true, data: installed }]);
      await settle(() => alerts().length > 0);
      await press(w.retry);
      await settle(() => (screen.queryByRole("status")?.textContent ?? "") === w.installed);
      expect(alerts().length).toBe(0);
      const row = screen.queryByRole("status")?.closest("section");
      expect(row?.contains(document.activeElement) === true).toBe(true);
      expect(document.activeElement === document.body).toBe(false);
    });

    test("Try again refused again keeps the focus on the new Try again button", async () => {
      mount(w.lang, [REFUSED]);
      await settle(() => alerts().length > 0);
      await press(w.retry);
      await settle(() => alerts().length > 0);
      expect(alerts()[0]?.textContent?.includes("No room left")).toBe(true);
      expect(document.activeElement?.textContent).toBe(w.retry);
    });
  });
}
