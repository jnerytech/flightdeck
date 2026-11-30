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

/** Issue #5029: while an install or a remove is out, the row says so and a second one cannot start. */
const info = (status: TelemetryOptInStatus["status"]): TelemetryOptInStatus => ({
  status,
  settingsPath: "/home/x/.claude/settings.json",
  receiverUrl: null,
  conflicts: [],
});

const LANGS = [
  {
    lang: "en",
    install: "Install telemetry",
    uninstall: "Remove telemetry",
    installing: "Installing…",
    removing: "Removing…",
    installed: "Installed",
    outdated: "Out of date: install again",
  },
  {
    lang: "pt-BR",
    install: "Instalar telemetria",
    uninstall: "Remover telemetria",
    installing: "Instalando…",
    removing: "Removendo…",
    installed: "Instalada",
    outdated: "Desatualizada: instale de novo",
  },
] as const;

/** The status answers "outdated" (both buttons usable); an install or a remove waits for `release`. */
function mount(lang: "en" | "pt-BR") {
  const writes: string[] = [];
  const release: { done: (value: TelemetryOptInStatus) => void } = { done: () => {} };
  const store = {
    hostRequest: async () => ({ ok: true, data: info("outdated") }),
    hostCommand: async (_host: string, type: string) => {
      writes.push(type);
      return new Promise<TelemetryOptInStatus>((resolve) => {
        release.done = resolve;
      });
    },
  } as never;
  render(
    <TContext.Provider value={translator(lang)}>
      <TelemetrySection store={store} hostId="h1" />
    </TContext.Provider>,
  );
  return { writes, release };
}

const status = () => screen.queryByRole("status")?.textContent ?? "";
const press = (name: string) =>
  act(async () => {
    const found = screen.queryByRole("button", { name });
    expect(found).not.toBeNull();
    fireEvent.click(found as HTMLElement);
  });
const confirm = (name: string) =>
  act(async () => {
    const dialog = screen.queryByRole("alertdialog");
    expect(dialog).not.toBeNull();
    fireEvent.click(within(dialog as HTMLElement).getByRole("button", { name }));
  });

for (const w of LANGS) {
  describe(`TelemetrySection, a write that is out (${w.lang})`, () => {
    test("the status says the install is under way, a second click opens nothing, and the answer shows the new status", async () => {
      const { writes, release } = mount(w.lang);
      await settle(() => status() === w.outdated);
      await press(w.install);
      await confirm(w.install);
      expect(status()).toBe(w.installing);
      await press(w.uninstall);
      await press(w.install);
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(writes).toEqual(["telemetry.install"]);
      await act(async () => release.done(info("installed")));
      await settle(() => status() === w.installed);
      expect(
        screen.queryByRole("button", { name: w.uninstall })?.getAttribute("aria-disabled"),
      ).toBeNull();
    });

    test("a remove says it is under way too", async () => {
      const { writes } = mount(w.lang);
      await settle(() => status() === w.outdated);
      await press(w.uninstall);
      await confirm(w.uninstall);
      expect(status()).toBe(w.removing);
      expect(writes).toEqual(["telemetry.uninstall"]);
    });
  });
}
