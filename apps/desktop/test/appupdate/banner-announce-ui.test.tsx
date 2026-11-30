import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { UpdateBanner } = await import("../../src/features/appupdate/update-banner.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

// Issue #5442: with automatic updates off, a version the background check finds puts the banner on the page
// and nothing says so to a screen reader. A status that is always in the page names the version, and says
// nothing when updates are automatic (the card of #4057 speaks then).
const SAID = {
  en: "Flightdeck 1.2.3 available",
  "pt-BR": "Flightdeck 1.2.3 disponível",
} as const;

/** The banner on a store whose updater finds `1.2.3`; the check is not run until the test asks. */
async function mount(lang: "en" | "pt-BR", auto: boolean) {
  const mem = memoryPlatform(false, lang);
  mem.platform.updater = {
    supported: true,
    check: async () => ({ version: "1.2.3", notes: "" }),
    download: async () => {},
    installDownloaded: async () => {},
    install: async () => {},
  };
  const store = new AppStore(mem.platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  store.settings.setAutoUpdate(auto);
  render(
    <TContext.Provider value={store.i18n.t}>
      <UpdateBanner store={store} />
    </TContext.Provider>,
  );
  return store;
}

/** The text of the status elements in the page: what a screen reader is told without moving. */
const statuses = () =>
  Array.from(document.querySelectorAll("output, [role='status']"))
    .map((node) => node.textContent ?? "")
    .join("|");

/** The status elements in the page. */
const outputs = () => document.querySelectorAll("output");

describe.each(["en", "pt-BR"] as const)("update banner announcement (%s)", (lang) => {
  test("a version found while the banner is mounted is announced by the status that was already there", async () => {
    const store = await mount(lang, false);
    expect(outputs().length).toBe(1);
    expect(statuses()).toBe("");
    const before = outputs()[0];
    await act(async () => store.appUpdates.check());
    await settle(() => statuses() === SAID[lang], 3000, "the status naming the version");
    expect(outputs().length).toBe(1);
    expect(outputs()[0] === before).toBe(true);
    expect(statuses()).toBe(SAID[lang]);
  });

  test("automatic updates leave the banner silent although a version is on offer", async () => {
    const store = await mount(lang, true);
    await act(async () => store.appUpdates.check());
    expect(store.getState().appUpdate.offer?.version).toBe("1.2.3");
    expect(screen.queryByRole("region") === null).toBe(true);
    expect(statuses()).toBe("");
  });
});
