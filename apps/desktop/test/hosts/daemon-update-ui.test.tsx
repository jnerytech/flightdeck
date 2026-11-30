import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { DaemonUpdate } = await import("../../src/features/hosts/daemon-update.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const LONG = `https://example.test/${"a".repeat(90)}`;

/** The update panel of a host that offers 9.9.9, with a store whose update calls the test holds. */
function setup(language: "en" | "pt-BR", extra: Record<string, unknown> = {}, error?: string) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const calls: string[] = [];
  let release: () => void = () => {};
  store.hostUpdate.check = (async () => {
    calls.push("check");
    await new Promise<void>((resolve) => {
      release = resolve;
    });
  }) as never;
  store.hostUpdate.apply = (async () => {
    calls.push("apply");
  }) as never;
  const host = (more: Record<string, unknown> = {}) =>
    ({
      id: "h1",
      name: "pc",
      status: "online",
      hostInfo: {
        update: {
          available: true,
          version: "9.9.9",
          checkedAt: "2026-11-04T11:00:00Z",
          ...(error ? { error } : {}),
        },
      },
      ...extra,
      ...more,
    }) as never;
  const view = (more: Record<string, unknown> = {}) => (
    <DaemonUpdate store={store} host={host(more)} />
  );
  return { store, calls, release: () => release(), view };
}

const click = async (element: HTMLElement | null) => {
  expect(element !== null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
  await act(async () => void (element && fireEvent.click(element)));
};

for (const language of ["en", "pt-BR"] as const) {
  describe(`daemon-update-ui: the focus and a long text (${language})`, () => {
    test(`Check for updates answers the press at once, once, and keeps the focus (#5318)`, async () => {
      const { store, calls, release, view } = setup(language);
      const t = store.i18n.t;
      render(view());
      const button = screen.queryByRole("button", { name: t("daemonUpdate.check") });
      button?.focus();
      await click(button);
      await click(button);
      expect(calls).toEqual(["check"]);
      expect(button?.getAttribute("aria-busy")).toBe("true");
      await act(async () => release());
      await settle(() => button?.getAttribute("aria-busy") !== "true");
      expect(document.activeElement === button).toBe(true); // NOSONAR: a failed toBe on a DOM node prints its whole happy-dom graph; the boolean fails in one line
    });

    test(`confirming the update moves the focus to the "updating" line (#5318)`, async () => {
      const { store, calls, view } = setup(language);
      const t = store.i18n.t;
      const { rerender } = render(view());
      await click(
        screen.queryByRole("button", { name: t("daemonUpdate.button", { version: "9.9.9" }) }),
      );
      const dialog = screen.queryByRole("alertdialog");
      await click(
        dialog ? within(dialog).queryByRole("button", { name: t("daemonUpdate.confirm") }) : null,
      );
      expect(calls).toEqual(["apply"]);
      // The host reports the update as under way: the button is gone.
      rerender(view({ daemonUpdate: { target: "9.9.9", failed: null } }));
      const line = screen.queryByText(t("daemonUpdate.updating"));
      expect(line !== null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
      await settle(() => document.activeElement === line);
    });

    test(`a long check error and a long refusal break inside the panel (#5319)`, async () => {
      const { store, view } = setup(language, { updateCheck: { busy: false, failed: LONG } }, LONG);
      const t = store.i18n.t;
      render(view());
      const breaks = (text: string) => {
        const line = screen.queryByText(text);
        return /\b(wrap-anywhere|break-words)\b/.test(line?.getAttribute("class") ?? "");
      };
      expect({
        error: breaks(t("daemonUpdate.lastError", { error: LONG })),
        refused: breaks(t("daemonUpdate.checkFailed", { reason: LONG })),
      }).toEqual({ error: true, refused: true });
    });
  });
}
