import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { MaintenanceSection } = await import("../../src/features/maintenance/ui.ts");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

/**
 * #5077: a refused Back up now, Simulate or Clean up must not raise the banner's Try again, which re-sends the
 * command and drops the answer (a real clean-up would run again without its confirmation).
 * #5078: the backup path in the outcome has no spaces, so it must break inside its word at 360 px; happy-dom has no
 * layout, so the test asserts the class.
 */
const WORDS = {
  en: { backup: "Back up this host's database", dry: "Simulate", clean: "Clean up old data" },
  "pt-BR": {
    backup: "Fazer backup do banco deste host",
    dry: "Simular",
    clean: "Limpar dados antigos",
  },
} as const;
const STATUS = {
  dbBytes: 2048,
  lastBackup: null,
  backups: [],
  lastPrune: null,
  counts: { sessions: 7, events: 30, externalSessions: 2 },
};
const LONG_PATH = `/data/${"a-very-long-backup-folder-".repeat(3)}backup-1.db`;

async function section(lang: "en" | "pt-BR", answer: (type: string) => unknown) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  const options: Array<{ type: string; opts: unknown }> = [];
  store.hostCommand = (async (_host: string, type: string, _payload: unknown, opts?: unknown) => {
    if (type !== "maintenance.status") options.push({ type, opts });
    return answer(type);
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <MaintenanceSection store={store} hostId="h1" />
    </TContext.Provider>,
  );
  await settle(() => screen.queryByRole("button", { name: WORDS[lang].backup }) !== null);
  await act(async () => {});
  return options;
}
const click = async (name: string, inDialog = false) => {
  const scope = inDialog ? within(screen.queryByRole("alertdialog") as HTMLElement) : screen;
  const button = scope.queryByRole("button", { name });
  expect(button).not.toBeNull();
  await act(async () => {
    fireEvent.click(button as HTMLElement);
  });
};

describe.each(["en", "pt-BR"] as const)("the Maintenance panel actions (%s)", (lang) => {
  const w = WORDS[lang];

  test("Back up, Simulate and Clean up are each sent with the banner retry off (#5077)", async () => {
    const asked = await section(lang, (type) => (type === "maintenance.status" ? STATUS : null));
    await click(w.backup);
    await click(w.dry);
    await click(w.clean);
    await click(w.clean, true);
    expect(asked.map((a) => a.type)).toEqual([
      "maintenance.backup",
      "maintenance.prune",
      "maintenance.prune",
    ]);
    expect(asked.map((a) => a.opts)).toEqual([
      { retry: false },
      { retry: false },
      { retry: false },
    ]);
  });

  test("a long backup path in the outcome breaks inside its word (#5078)", async () => {
    await section(lang, (type) =>
      type === "maintenance.status"
        ? STATUS
        : type === "maintenance.backup"
          ? { path: LONG_PATH }
          : null,
    );
    await click(w.backup);
    await settle(() => (screen.queryByRole("status")?.textContent ?? "").includes(LONG_PATH));
    const line = screen.queryByRole("status");
    expect(line?.textContent?.includes(LONG_PATH)).toBe(true);
    expect(line?.className.includes("wrap-anywhere")).toBe(true);
  });
});
