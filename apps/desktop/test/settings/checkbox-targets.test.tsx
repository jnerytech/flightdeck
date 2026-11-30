import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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

/** The panes that show their checkboxes only once there is data (a watch rule, a messaging rule) cannot render with the empty store: their source is read. */
test("the Watch and Messaging rules checkboxes carry the shared target class too (#5403)", () => {
  const root = resolve(import.meta.dir, "../../src/features");
  // An input runs to its own `/>`: an arrow function in `onChange` holds a `>`, so `[^>]*` would stop early.
  const input = /<input\b(?:(?!\/>)[\s\S])*?type="checkbox"(?:(?!\/>)[\s\S])*?\/>/g;
  const files = ["watch/watch-settings-section.tsx", "messaging/rules-section.tsx"];
  const found = files.flatMap((file) =>
    (readFileSync(resolve(root, file), "utf8").match(input) ?? []).map((tag) => ({ file, tag })),
  );
  const small = found.filter(({ tag }) => !tag.includes("hit-control")).map(({ file }) => file);
  expect({ found: found.length >= 3, small }).toEqual({ found: true, small: [] });
});
