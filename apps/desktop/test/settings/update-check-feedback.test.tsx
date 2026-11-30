import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { Settings } = await import("../../src/features/settings/page.tsx");
const { UpdateBanner } = await import("../../src/features/appupdate/update-banner.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const CHECK = "Procurar atualização agora";
const UP_TO_DATE = "Você está na versão mais recente";

function setup(
  appUpdate: object,
  onCheckUpdate: () => Promise<void> | void,
  report: { notify?(enabled: boolean): void; auto?(enabled: boolean): void } = {},
  lang: "en" | "pt-BR" = "pt-BR",
) {
  const mem = memoryPlatform(false, lang);
  const store = new AppStore(mem.platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const settings = { ...store.getState().settings, updaterSupported: true };
  render(
    <Settings
      store={store}
      settings={settings}
      onCloseToTray={() => {}}
      onAutostart={() => {}}
      onGlobalShortcut={() => {}}
      onShortcuts={() => {}}
      appUpdate={appUpdate as never}
      onCheckUpdate={onCheckUpdate as never}
      onNotifyUpdates={(enabled) => report.notify?.(enabled)}
      onAutoUpdate={(enabled) => report.auto?.(enabled)}
      theme="system"
      onTheme={() => {}}
      density="comfortable"
      onDensity={() => {}}
      lang={lang}
      onLang={() => {}}
      t={store.i18n.t}
    />,
  );
  return { store, mem };
}

const button = () => screen.getByRole("button", { name: CHECK }) as HTMLButtonElement;
const click = (el: Element) =>
  act(async () => {
    fireEvent.click(el);
  });

describe("check for updates: the answer is at the button (#2597)", () => {
  test("the button is busy while the check runs and a second press starts no second check", async () => {
    let checks = 0;
    let finish: () => void = () => {};
    const running = new Promise<void>((resolve) => {
      finish = resolve;
    });
    setup({ upToDate: false, error: null }, () => {
      checks += 1;
      return running;
    });
    await click(button());
    expect(button().disabled).toBe(true);
    expect(button().getAttribute("aria-busy")).toBe("true");
    await click(button());
    expect(checks).toBe(1);
    await act(async () => {
      finish();
    });
    expect(button().disabled).toBe(false);
  });

  test("the up to date line is a status, an <output> element (Sonar S6819)", () => {
    setup({ upToDate: true, error: null }, () => {});
    const line = screen.queryByText(UP_TO_DATE);
    expect(line).not.toBeNull();
    // A boolean, not the node itself: a failed diff of a DOM node would print the whole page.
    const announced = screen.queryAllByRole("status").some((node) => node === line);
    expect([line?.tagName, announced]).toEqual(["OUTPUT", true]);
  });

  test("a failed check is shown beside the button as an alert", () => {
    setup({ upToDate: false, error: "Falha ao procurar atualização: sem rede" }, () => {});
    const alert = screen.queryByRole("alert");
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("sem rede");
    // Beside the button: the same panel as the check button.
    expect(alert?.parentElement?.contains(button())).toBe(true);
  });

  test("each update checkbox reports its new state to the page", async () => {
    const reported: string[] = [];
    setup({ upToDate: false, error: null }, () => {}, {
      notify: (on) => reported.push(`notify:${on}`),
      auto: (on) => reported.push(`auto:${on}`),
    });
    const notify = screen.getByRole("checkbox", { name: "Avisar sobre atualizações" });
    const auto = screen.getByRole("checkbox", { name: "Atualizar automaticamente" });
    const flipped = (box: HTMLElement) => !(box as HTMLInputElement).checked;
    const [notifyTo, autoTo] = [flipped(notify), flipped(auto)];
    await click(notify);
    await click(auto);
    expect(reported).toEqual([`notify:${notifyTo}`, `auto:${autoTo}`]);
  });

  test("a failed check whose message is one long word breaks inside the panel (#4896)", () => {
    const url = `https://updates.example.invalid/releases/${"a".repeat(80)}/latest.json`;
    setup({ upToDate: false, error: `Falha ao procurar atualização: ${url}` }, () => {});
    expect(screen.queryByRole("alert")?.classList.contains("wrap-anywhere") ?? false).toBe(true);
  });

  test("no error, no alert", () => {
    setup({ upToDate: false, error: null }, () => {});
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("the banner at the top still shows the failed check", async () => {
    const mem = memoryPlatform(false, "pt-BR");
    mem.platform.updater.check = async () => {
      throw new Error("sem rede");
    };
    const store = new AppStore(mem.platform, { baseDelayMs: 600_000 });
    store.i18n.start();
    render(<UpdateBanner store={store} />);
    await act(async () => {
      await store.appUpdates.check();
    });
    expect(screen.queryByText(/sem rede/)).not.toBeNull();
  });
});

const REPEAT = {
  en: { check: "Check for updates now", upToDate: "You are on the latest version" },
  "pt-BR": { check: CHECK, upToDate: UP_TO_DATE },
} as const;

describe.each(["en", "pt-BR"] as const)(
  "a repeated check says its answer again (%s, #5237)",
  (lang) => {
    const w = REPEAT[lang];
    const press = () =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name: w.check }));
      });
    const gate = () => {
      let release: () => void = () => {};
      const done = new Promise<void>((resolve) => {
        release = resolve;
      });
      return { done, release };
    };

    test("the old up to date line goes while the check runs and comes back with its answer", async () => {
      const check = gate();
      setup({ upToDate: true, error: null }, () => check.done, {}, lang);
      expect(screen.queryByText(w.upToDate) !== null, "the first answer was not shown").toBe(true);
      await press();
      expect(
        screen.queryByText(w.upToDate) !== null,
        "the answer of the last check stayed while the next one ran",
      ).toBe(false);
      await act(async () => {
        check.release();
      });
      expect(screen.queryByText(w.upToDate) !== null, "the answer did not come back").toBe(true);
    });

    test("the status region is on the page before the first answer, so its text is announced when it comes", async () => {
      const check = gate();
      setup({ upToDate: false, error: null }, () => check.done, {}, lang);
      const region = screen
        .getByRole("button", { name: w.check })
        .parentElement?.querySelector("output");
      expect(region != null, "no status region before the first answer").toBe(true);
      // Hidden with display:none until it has text, a region would be mounted anew and may not be read.
      expect(region?.classList.contains("empty:hidden") ?? true).toBe(false);
    });

    test("the old failure goes while the check runs and comes back when it fails again", async () => {
      const check = gate();
      setup({ upToDate: false, error: "Failed: no network" }, () => check.done, {}, lang);
      expect(screen.queryByRole("alert") !== null, "the failure was not shown").toBe(true);
      await press();
      expect(
        screen.queryByRole("alert") !== null,
        "the failure of the last check stayed while the next one ran",
      ).toBe(false);
      await act(async () => {
        check.release();
      });
      expect(screen.queryByRole("alert") !== null, "the failure did not come back").toBe(true);
    });
  },
);
