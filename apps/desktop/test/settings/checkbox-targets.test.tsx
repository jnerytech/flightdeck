import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { cleanup, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { Settings } = await import("../../src/features/settings/page.tsx");

afterEach(cleanup);

/** Every checkbox on the Settings page is a 24 px target (WCAG 2.5.8): the shared `hit-control` class, as Notifications has (#4435). */
describe.each(["en", "pt-BR"] as const)(
  "Settings: every checkbox is a 24 px target (%s)",
  (lang) => {
    test("Appearance, Window and Updates checkboxes carry the shared target class (#5403)", () => {
      const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
      store.i18n.start();
      const settings = { ...store.getState().settings, updaterSupported: true };
      const { container } = render(
        <Settings
          store={store}
          settings={settings}
          onCloseToTray={() => {}}
          onAutostart={() => {}}
          onGlobalShortcut={() => {}}
          onShortcuts={() => {}}
          appUpdate={{ status: "idle" } as never}
          onCheckUpdate={(() => {}) as never}
          onNotifyUpdates={() => {}}
          onAutoUpdate={() => {}}
          theme="system"
          onTheme={() => {}}
          density="comfortable"
          onDensity={() => {}}
          lang={lang}
          onLang={() => {}}
          t={store.i18n.t}
        />,
      );
      const boxes = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
      const small = boxes
        .filter((el) => !el.classList.contains("hit-control"))
        .map((el) => el.closest("label")?.textContent ?? "(no label)");
      expect({ count: boxes.length >= 6, small }).toEqual({ count: true, small: [] });
    });
  },
);
